"""Create a per-user local development CA, trust it and issue a localhost certificate."""

import argparse
import ipaddress
import os
import platform
import shutil
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.types import PrivateKeyTypes
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID
from dotenv import set_key, unset_key

DOCS = "docs/development.md#trusted-local-https"
CA_NAME = "Office local development CA"
CA_DAYS = 5 * 365
SITE_DAYS = 365
RENEW_BEFORE = timedelta(days=30)
CONTAINER_DIR = "/etc/local-tls"
TLS_CONFIGURATION = f"tls {CONTAINER_DIR}/localhost.pem {CONTAINER_DIR}/localhost-key.pem"
LOGIN_KEYCHAIN = Path.home() / "Library/Keychains/login.keychain-db"


class LocalTlsError(Exception):
    pass


def data_dir() -> Path:
    override = os.environ.get("LOCAL_TLS_DATA_DIR")
    if override:
        return Path(override)
    if sys.platform == "darwin":
        return Path.home() / "Library/Application Support/office-local-tls"
    base = os.environ.get("XDG_DATA_HOME") or Path.home() / ".local/share"
    return Path(base) / "office-local-tls"


def _private_dir(path: Path) -> Path:
    path.mkdir(parents=True, exist_ok=True)
    path.chmod(0o700)
    return path


def _write_private(path: Path, data: bytes, mode: int) -> None:
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(descriptor, "wb") as handle:
        handle.write(data)
    path.chmod(mode)


def _key_pem(key) -> bytes:
    return key.private_bytes(
        serialization.Encoding.PEM,
        serialization.PrivateFormat.PKCS8,
        serialization.NoEncryption(),
    )


def _load_cert(path: Path) -> x509.Certificate | None:
    if not path.is_file():
        return None
    try:
        return x509.load_pem_x509_certificate(path.read_bytes())
    except ValueError:
        return None


def _expires_at(cert: x509.Certificate) -> datetime:
    return cert.not_valid_after_utc


def _name(common_name: str) -> x509.Name:
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, common_name)])


def create_ca(directory: Path, now: datetime) -> x509.Certificate:
    key = ec.generate_private_key(ec.SECP256R1())
    name = _name(CA_NAME)
    permitted = [
        x509.DNSName("localhost"),
        x509.IPAddress(ipaddress.ip_network("127.0.0.1/32")),
        x509.IPAddress(ipaddress.ip_network("::1/128")),
    ]
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=CA_DAYS))
        .add_extension(x509.BasicConstraints(ca=True, path_length=0), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=False,
                content_commitment=False,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=True,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(x509.NameConstraints(permitted, None), critical=True)
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(key.public_key()), critical=False)
        .sign(key, hashes.SHA256())
    )
    _write_private(directory / "ca-key.pem", _key_pem(key), 0o600)
    _write_private(directory / "ca.pem", cert.public_bytes(serialization.Encoding.PEM), 0o600)
    return cert


def _load_key(path: Path) -> PrivateKeyTypes | None:
    if not path.is_file():
        return None
    try:
        return serialization.load_pem_private_key(path.read_bytes(), None)
    except ValueError, TypeError:
        # TypeError: the key is password-protected.
        return None


def _load_ca(directory: Path) -> tuple[x509.Certificate, ec.EllipticCurvePrivateKey]:
    cert = _load_cert(directory / "ca.pem")
    key = _load_key(directory / "ca-key.pem")
    if not cert or not isinstance(key, ec.EllipticCurvePrivateKey):
        raise LocalTlsError(
            "The local development CA is missing or unreadable. "
            f"Run: uv run --frozen python scripts/local-tls.py install\nSee {DOCS}"
        )
    return cert, key


def issue_site_certificate(directory: Path, now: datetime) -> x509.Certificate:
    ca_cert, ca_key = _load_ca(directory)
    key = ec.generate_private_key(ec.SECP256R1())
    cert = (
        x509.CertificateBuilder()
        .subject_name(_name("localhost"))
        .issuer_name(ca_cert.subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now - timedelta(minutes=5))
        .not_valid_after(now + timedelta(days=SITE_DAYS))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), critical=False)
        .add_extension(
            x509.SubjectAlternativeName(
                [
                    x509.DNSName("localhost"),
                    x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
                    x509.IPAddress(ipaddress.ip_address("::1")),
                ]
            ),
            critical=False,
        )
        .add_extension(
            x509.AuthorityKeyIdentifier.from_issuer_public_key(ca_key.public_key()), critical=False
        )
        .sign(ca_key, hashes.SHA256())
    )
    site = _private_dir(directory / "site")
    _write_private(site / "localhost-key.pem", _key_pem(key), 0o600)
    _write_private(site / "localhost.pem", cert.public_bytes(serialization.Encoding.PEM), 0o644)
    return cert


def ensure_ca(directory: Path, now: datetime) -> tuple[x509.Certificate, bool]:
    _private_dir(directory)
    cert = _load_cert(directory / "ca.pem")
    if cert and (directory / "ca-key.pem").is_file() and _expires_at(cert) > now:
        return cert, False
    return create_ca(directory, now), True


def ensure_site_certificate(directory: Path, now: datetime, force: bool = False) -> bool:
    cert = _load_cert(directory / "site/localhost.pem")
    usable = cert and (directory / "site/localhost-key.pem").is_file()
    if usable and not force and _expires_at(cert) - now > RENEW_BEFORE:
        return False
    issue_site_certificate(directory, now)
    return True


def _fingerprint(cert: x509.Certificate) -> str:
    return cert.fingerprint(hashes.SHA1()).hex().upper()  # noqa: S303 - keychain lookup id only


def _security(*arguments: str) -> subprocess.CompletedProcess:
    return subprocess.run(["security", *arguments], capture_output=True, text=True, check=False)


def _supported_platform() -> str:
    system = os.environ.get("LOCAL_TLS_PLATFORM") or platform.system()
    if system == "Linux" and (os.environ.get("WSL_DISTRO_NAME") or os.environ.get("WSL_INTEROP")):
        return "WSL2"
    return system


def _require_platform() -> str:
    system = _supported_platform()
    if system not in ("Darwin", "WSL2"):
        raise _unsupported(system)
    return system


def _certutil(*arguments: str) -> subprocess.CompletedProcess:
    return subprocess.run(["certutil.exe", *arguments], capture_output=True, text=True, check=False)


def _windows_path(path: Path) -> str | None:
    if not shutil.which("wslpath"):
        return None
    result = subprocess.run(
        ["wslpath", "-w", str(path)], capture_output=True, text=True, check=False
    )
    return result.stdout.strip() if result.returncode == 0 and result.stdout.strip() else None


def _manual_windows_command(directory: Path, action: str, fingerprint: str | None) -> str:
    if action == "-addstore":
        ca_path = directory / "ca.pem"
        converted = _windows_path(ca_path)
        if converted:
            return f"certutil.exe -user -addstore Root {converted}"
        return (
            f"certutil.exe -user -addstore Root <Windows path to a copy of {ca_path}> "
            "(copy ca.pem to a Windows folder first)"
        )
    return f"certutil.exe -user {action} Root {fingerprint or '<SHA-1 hash of the CA>'}"


def _require_wsl_interop(directory: Path, action: str, fingerprint: str | None) -> None:
    if shutil.which("certutil.exe") and shutil.which("wslpath"):
        return
    raise LocalTlsError(
        "WSL interop is unavailable, so certutil.exe and wslpath cannot be run. "
        "Run this in a Windows terminal for your user instead:\n"
        f"  {_manual_windows_command(directory, action, fingerprint)}\n"
        f"See {DOCS}"
    )


def _require_interop(system: str, directory: Path, action: str, fingerprint: str | None) -> None:
    if system == "WSL2":
        _require_wsl_interop(directory, action, fingerprint)


def _trust_wsl(directory: Path, cert: x509.Certificate) -> None:
    converted = _windows_path(directory / "ca.pem")
    result = _certutil("-user", "-addstore", "Root", converted or "")
    if converted is None or result.returncode != 0:
        raise LocalTlsError(
            "Trusting the CA failed (the Windows confirmation may have been declined or "
            "blocked by policy). Local stacks keep using Caddy's internal certificate. "
            f"Run this in a Windows terminal instead:\n  "
            f"{_manual_windows_command(directory, '-addstore', None)}\nSee {DOCS}"
        )
    (directory / "trusted").write_text(_fingerprint(cert))


def _unsupported(system: str) -> LocalTlsError:
    return LocalTlsError(
        f"Trusted local HTTPS is not supported on {system} yet. Local stacks keep using "
        "Caddy's internal certificate. Manual steps: "
        f"{DOCS}"
    )


def _trust_macos(directory: Path, cert: x509.Certificate) -> None:
    result = _security(
        "add-trusted-cert",
        "-r",
        "trustRoot",
        "-k",
        str(LOGIN_KEYCHAIN),
        str(directory / "ca.pem"),
    )
    if result.returncode != 0:
        raise LocalTlsError(
            "Trusting the CA failed (device management may block it): "
            f"{result.stderr.strip() or result.stdout.strip()}\n"
            "Local stacks keep using Caddy's internal certificate. "
            f"See {DOCS}"
        )
    (directory / "trusted").write_text(_fingerprint(cert))


def _untrust(system: str, fingerprint: str) -> bool:
    if system == "WSL2":
        return _certutil("-user", "-delstore", "Root", fingerprint).returncode == 0
    return (
        _security("delete-certificate", "-t", "-Z", fingerprint, str(LOGIN_KEYCHAIN)).returncode
        == 0
    )


def _remove_trust(system: str, fingerprint: str) -> None:
    # A failed delete is fine when the entry is already gone, for example removed by hand.
    if _untrust(system, fingerprint) or not _is_trusted_fingerprint(fingerprint):
        return
    raise LocalTlsError(
        "Removing the CA from the trust store failed, so nothing was deleted. Fix the cause "
        "(a confirmation may have been declined or policy blocked it) and retry uninstall. "
        f"See {DOCS}"
    )


def _clear_env(env_file: Path) -> bool:
    if not env_file.exists():
        return False
    unset_key(env_file, "TLS_CONFIGURATION")
    unset_key(env_file, "LOCAL_TLS_CERT_DIR")
    return True


def _write_env(directory: Path, env_file: Path) -> None:
    set_key(env_file, "TLS_CONFIGURATION", TLS_CONFIGURATION)
    set_key(env_file, "LOCAL_TLS_CERT_DIR", str(directory / "site"))


def _is_marked_trusted(directory: Path, ca_cert: x509.Certificate) -> bool:
    marker = directory / "trusted"
    return marker.is_file() and marker.read_text() == _fingerprint(ca_cert)


def configure(directory: Path, env_file: Path, now: datetime) -> bool:
    """Wire a trusted CA into a stack's .env; otherwise leave the TLS settings unset."""
    ca_cert = _load_cert(directory / "ca.pem")
    if (
        ca_cert is None
        or not (directory / "ca-key.pem").is_file()
        or _expires_at(ca_cert) <= now
        or not _is_marked_trusted(directory, ca_cert)
    ):
        _clear_env(env_file)
        return False
    ensure_site_certificate(directory, now)
    _write_env(directory, env_file)
    return True


CA_FILES = ("ca.pem", "ca-key.pem", "trusted", "site/localhost.pem", "site/localhost-key.pem")


def _snapshot(directory: Path) -> dict[str, tuple[bytes, int]]:
    return {
        name: ((directory / name).read_bytes(), (directory / name).stat().st_mode & 0o777)
        for name in CA_FILES
        if (directory / name).is_file()
    }


def _restore(directory: Path, saved: dict[str, tuple[bytes, int]]) -> None:
    for name in CA_FILES:
        (directory / name).unlink(missing_ok=True)
    for name, (data, mode) in saved.items():
        _private_dir((directory / name).parent)
        _write_private(directory / name, data, mode)
    _remove_empty_dirs(directory)


def _remove_empty_dirs(directory: Path) -> None:
    for path in (directory / "site", directory):
        if path.is_dir() and not any(path.iterdir()):
            path.rmdir()


def install(directory: Path, env_file: Path, now: datetime) -> list[str]:
    system = _require_platform()
    _require_interop(system, directory, "-addstore", None)
    messages = []
    saved = _snapshot(directory)
    previous = _load_cert(directory / "ca.pem")
    ca_cert, created = ensure_ca(directory, now)
    if created:
        (directory / "trusted").unlink(missing_ok=True)
        messages.append("Created the local development CA.")
    trusted = directory / "trusted"
    if not trusted.is_file() or trusted.read_text() != _fingerprint(ca_cert):
        try:
            (_trust_wsl if system == "WSL2" else _trust_macos)(directory, ca_cert)
        except LocalTlsError:
            if created:
                _restore(directory, saved)
            _clear_env(env_file)
            raise
        messages.append("Trusted the CA for the current user.")
    if created and previous is not None:
        _untrust(system, _fingerprint(previous))
    force = created
    if ensure_site_certificate(directory, now, force):
        messages.append("Issued the localhost certificate.")
    _write_env(directory, env_file)
    messages.append(f"Updated {env_file}. Run: docker compose up -d web")
    return messages


def _is_trusted_fingerprint(fingerprint: str) -> bool:
    system = _supported_platform()
    if system == "WSL2":
        return _certutil("-user", "-verifystore", "Root", fingerprint).returncode == 0
    if system != "Darwin":
        return False
    result = _security("find-certificate", "-a", "-Z", "-c", CA_NAME, str(LOGIN_KEYCHAIN))
    return result.returncode == 0 and fingerprint in result.stdout.upper()


def _date(cert: x509.Certificate | None) -> str:
    return _expires_at(cert).date().isoformat() if cert else "missing"


def status(directory: Path) -> list[str]:
    ca_cert = _load_cert(directory / "ca.pem")
    _require_interop(
        _supported_platform(), directory, "-verifystore", _fingerprint(ca_cert) if ca_cert else None
    )
    if ca_cert is None:
        return ["No local development CA found. Run: scripts/local-tls.py install"]
    site = _load_cert(directory / "site/localhost.pem")
    trusted = _is_trusted_fingerprint(_fingerprint(ca_cert))
    return [
        f"CA: present, expires {_date(ca_cert)}",
        f"Trusted: {'yes' if trusted else 'no'}",
        f"localhost certificate: expires {_date(site)}",
    ]


def _recorded_fingerprint(directory: Path, ca_cert: x509.Certificate | None) -> str | None:
    if ca_cert is not None:
        return _fingerprint(ca_cert)
    marker = directory / "trusted"
    return marker.read_text().strip().upper() or None if marker.is_file() else None


def uninstall(directory: Path, env_file: Path) -> list[str]:
    system = _supported_platform()
    ca_cert = _load_cert(directory / "ca.pem")
    fingerprint = _recorded_fingerprint(directory, ca_cert)
    _require_interop(system, directory, "-delstore", fingerprint)
    if not any((directory / name).exists() for name in CA_FILES):
        return ["Nothing to uninstall."]
    messages = []
    if fingerprint and system in ("WSL2", "Darwin"):
        _remove_trust(system, fingerprint)
    else:
        messages.append(
            "The CA certificate is unreadable and no trust record exists, so its trust entry "
            f"could not be identified. Remove '{CA_NAME}' from your trust store by hand."
        )
    for name in CA_FILES:
        (directory / name).unlink(missing_ok=True)
    _remove_empty_dirs(directory)
    messages.append("Removed the local development CA, its key and the localhost certificate.")
    if _clear_env(env_file):
        messages.append(f"Removed the TLS settings from {env_file}. Run: docker compose up -d web")
    return messages


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    install_parser = sub.add_parser("install", help="create, trust and issue")
    install_parser.add_argument("--env-file", type=Path, default=Path(".env"))
    configure_parser = sub.add_parser("configure", help="wire an existing CA into a stack")
    status_parser = sub.add_parser("status", help="show CA, trust and expiry")
    uninstall_parser = sub.add_parser("uninstall", help="remove trust, CA and certificate")
    for command_parser in (configure_parser, status_parser, uninstall_parser):
        command_parser.add_argument("--env-file", type=Path, default=Path(".env"))
    args = parser.parse_args(argv)
    try:
        if args.command == "install":
            lines = install(data_dir(), args.env_file, datetime.now(UTC))
        elif args.command == "configure":
            configure(data_dir(), args.env_file, datetime.now(UTC))
            lines = []
        elif args.command == "status":
            lines = status(data_dir())
        else:
            lines = uninstall(data_dir(), args.env_file)
        for line in lines:
            print(line)
    except LocalTlsError as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
