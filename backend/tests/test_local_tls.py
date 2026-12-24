import ipaddress
import json
import os
import runpy
import shutil
import stat
import subprocess
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from cryptography import x509
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat

pytestmark = pytest.mark.repo_tooling

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts/local-tls.py"
module = runpy.run_path(str(SCRIPT))


@pytest.fixture
def fake_security(tmp_path):
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    log = tmp_path / "security.log"
    tool = bin_dir / "security"
    tool.write_text(
        '#!/bin/sh\necho "$@" >> "$FAKE_SECURITY_LOG"\n'
        '[ "$1" = find-certificate ] && echo "$FAKE_SECURITY_OUTPUT"\n'
        '[ -n "$FAKE_SECURITY_FAIL" ] && { echo "blocked by policy" >&2; exit 1; }\n'
        '[ "$1" = "$FAKE_SECURITY_FAIL_ON" ] && { echo "refused" >&2; exit 1; }\nexit 0\n'
    )
    tool.chmod(0o755)
    return bin_dir, log


def run_install(tmp_path, fake_security, *, platform="Darwin", fail=False):
    return run_cli(tmp_path, fake_security, "install", platform=platform, fail=fail)


def run_cli(
    tmp_path,
    fake_security,
    command,
    *,
    platform="Darwin",
    fail=False,
    keychain_output="",
    extra_env=None,
):
    bin_dir, log = fake_security
    env = {
        **os.environ,
        "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
        "FAKE_SECURITY_LOG": str(log),
        "LOCAL_TLS_DATA_DIR": str(tmp_path / "data"),
        "LOCAL_TLS_PLATFORM": platform,
        "FAKE_SECURITY_OUTPUT": keychain_output,
        **(extra_env or {}),
    }
    if fail:
        env["FAKE_SECURITY_FAIL"] = "1"
    return subprocess.run(
        [sys.executable, str(SCRIPT), command, "--env-file", str(tmp_path / ".env")],
        capture_output=True,
        text=True,
        env=env,
    )


def security_calls(log):
    return log.read_text().splitlines() if log.exists() else []


def test_install_trusts_login_keychain_for_current_user_only(tmp_path, fake_security):
    result = run_install(tmp_path, fake_security)

    assert result.returncode == 0, result.stderr
    (call,) = security_calls(fake_security[1])
    arguments = call.split()
    assert arguments[:5] == ["add-trusted-cert", "-r", "trustRoot", "-k", arguments[4]]
    assert arguments[4].endswith("Library/Keychains/login.keychain-db")
    assert "-d" not in arguments
    assert "System.keychain" not in call
    assert "docker compose up -d web" in result.stdout


def test_install_configures_env_and_is_idempotent(tmp_path, fake_security):
    run_install(tmp_path, fake_security)
    env_after_first = (tmp_path / ".env").read_text()
    site = tmp_path / "data/site"
    first = {p.name: p.read_bytes() for p in [*site.iterdir(), tmp_path / "data/ca.pem"]}

    second = run_install(tmp_path, fake_security)

    assert second.returncode == 0
    assert len(security_calls(fake_security[1])) == 1
    assert (tmp_path / ".env").read_text() == env_after_first
    assert {p.name: p.read_bytes() for p in [*site.iterdir(), tmp_path / "data/ca.pem"]} == first
    assert f"LOCAL_TLS_CERT_DIR='{site}'" in env_after_first
    assert "localhost-key.pem" in env_after_first
    assert sorted(p.name for p in site.iterdir()) == ["localhost-key.pem", "localhost.pem"]


def test_unsupported_platform_fails_with_docs_link(tmp_path, fake_security):
    result = run_install(tmp_path, fake_security, platform="Linux")

    assert result.returncode != 0
    assert "docs/development.md" in result.stderr
    assert not (tmp_path / ".env").exists()
    assert security_calls(fake_security[1]) == []


def test_failed_trust_fails_and_leaves_stack_unconfigured(tmp_path, fake_security):
    result = run_install(tmp_path, fake_security, fail=True)

    assert result.returncode != 0
    assert "internal certificate" in result.stderr
    assert not (tmp_path / ".env").exists()


def test_expired_ca_is_replaced_with_its_trust_entry(tmp_path, fake_security):
    directory = tmp_path / "data"
    old_time = datetime.now(UTC) - timedelta(days=6 * 365)
    old, _ = module["ensure_ca"](directory, old_time)
    (directory / "trusted").write_text(module["_fingerprint"](old))

    result = run_install(tmp_path, fake_security)

    assert result.returncode == 0, result.stderr
    calls = security_calls(fake_security[1])
    assert calls[0].startswith("add-trusted-cert")
    assert calls[1].startswith(f"delete-certificate -t -Z {module['_fingerprint'](old)}")
    new = x509.load_pem_x509_certificate((directory / "ca.pem").read_bytes())
    assert new.not_valid_after_utc > datetime.now(UTC)


def test_expired_ca_is_untrusted_even_without_trust_marker(tmp_path, fake_security):
    directory = tmp_path / "data"
    old, _ = module["ensure_ca"](directory, datetime.now(UTC) - timedelta(days=6 * 365))

    assert run_install(tmp_path, fake_security).returncode == 0

    assert any(
        call.startswith(f"delete-certificate -t -Z {module['_fingerprint'](old)}")
        for call in security_calls(fake_security[1])
    )


def test_failed_trust_leaves_no_ca_files_and_stacks_fall_back(tmp_path, fake_security):
    (tmp_path / ".env").write_text("TLS_CONFIGURATION=stale\nLOCAL_TLS_CERT_DIR=stale\nOTHER=1\n")

    assert run_install(tmp_path, fake_security, fail=True).returncode != 0

    assert not (tmp_path / "data").exists()
    assert (tmp_path / ".env").read_text() == "OTHER=1\n"


def test_failed_trust_restores_previous_expired_ca(tmp_path, fake_security):
    directory = tmp_path / "data"
    module["ensure_ca"](directory, datetime.now(UTC) - timedelta(days=6 * 365))
    before = (directory / "ca.pem").read_bytes()

    assert run_install(tmp_path, fake_security, fail=True).returncode != 0

    assert (directory / "ca.pem").read_bytes() == before
    assert not any(c.startswith("delete-certificate") for c in security_calls(fake_security[1]))


def installed_fingerprint(tmp_path):
    return module["_fingerprint"](
        x509.load_pem_x509_certificate((tmp_path / "data/ca.pem").read_bytes())
    )


def run_status(tmp_path, fake_security, *, trusted):
    output = f"SHA-1 hash: {installed_fingerprint(tmp_path)}" if trusted else ""
    return run_cli(tmp_path, fake_security, "status", keychain_output=output)


def test_status_without_ca_succeeds_and_says_so(tmp_path, fake_security):
    result = run_cli(tmp_path, fake_security, "status")

    assert result.returncode == 0
    assert "No local development CA" in result.stdout
    assert not (tmp_path / "data").exists()
    assert security_calls(fake_security[1]) == []


@pytest.mark.parametrize("trusted", [True, False])
def test_status_reports_trust_and_expiry_without_changes(tmp_path, fake_security, trusted):
    run_install(tmp_path, fake_security)
    before = {p: p.read_bytes() for p in (tmp_path / "data").rglob("*") if p.is_file()}
    ca = x509.load_pem_x509_certificate((tmp_path / "data/ca.pem").read_bytes())
    site = x509.load_pem_x509_certificate((tmp_path / "data/site/localhost.pem").read_bytes())

    result = run_status(tmp_path, fake_security, trusted=trusted)

    assert result.returncode == 0, result.stderr
    assert ("Trusted: yes" if trusted else "Trusted: no") in result.stdout
    assert ca.not_valid_after_utc.date().isoformat() in result.stdout
    assert site.not_valid_after_utc.date().isoformat() in result.stdout
    assert {p: p.read_bytes() for p in before} == before
    assert all(
        call.startswith(("add-trusted-cert", "find-certificate"))
        for call in security_calls(fake_security[1])
    )
    assert len(security_calls(fake_security[1])) == 2


def test_uninstall_removes_trust_entry_files_and_env_settings(tmp_path, fake_security):
    run_install(tmp_path, fake_security)
    fingerprint = installed_fingerprint(tmp_path)
    (tmp_path / ".env").write_text((tmp_path / ".env").read_text() + "OTHER=1\n")

    result = run_cli(tmp_path, fake_security, "uninstall")

    assert result.returncode == 0, result.stderr
    call = security_calls(fake_security[1])[-1].split()
    assert call[0] == "delete-certificate"
    assert call[call.index("-Z") + 1] == fingerprint
    assert call[-1].endswith("Library/Keychains/login.keychain-db")
    assert "System.keychain" not in " ".join(call)
    assert not (tmp_path / "data").exists()
    env = (tmp_path / ".env").read_text()
    assert "TLS_CONFIGURATION" not in env
    assert "LOCAL_TLS_CERT_DIR" not in env
    assert "OTHER=1" in env
    assert "docker compose up -d web" in result.stdout


def test_repeated_uninstall_succeeds_without_changes(tmp_path, fake_security):
    run_install(tmp_path, fake_security)
    run_cli(tmp_path, fake_security, "uninstall")
    calls = security_calls(fake_security[1])
    env = (tmp_path / ".env").read_text()

    result = run_cli(tmp_path, fake_security, "uninstall")

    assert result.returncode == 0, result.stderr
    assert security_calls(fake_security[1]) == calls
    assert (tmp_path / ".env").read_text() == env


def test_uninstall_fails_and_keeps_files_when_trust_removal_fails(tmp_path, fake_security):
    run_install(tmp_path, fake_security)
    before = snapshot(tmp_path / "data")
    env = (tmp_path / ".env").read_text()

    result = run_cli(
        tmp_path,
        fake_security,
        "uninstall",
        keychain_output=f"SHA-1 hash: {installed_fingerprint(tmp_path)}",
        extra_env={"FAKE_SECURITY_FAIL_ON": "delete-certificate"},
    )

    assert result.returncode != 0
    assert "retry" in result.stderr.lower()
    assert snapshot(tmp_path / "data") == before
    assert (tmp_path / ".env").read_text() == env


def test_uninstall_succeeds_when_trust_entry_is_already_gone(tmp_path, fake_security):
    run_install(tmp_path, fake_security)

    result = run_cli(
        tmp_path,
        fake_security,
        "uninstall",
        extra_env={"FAKE_SECURITY_FAIL_ON": "delete-certificate"},
    )

    assert result.returncode == 0, result.stderr
    assert not (tmp_path / "data").exists()


def test_uninstall_with_corrupt_ca_uses_trust_marker(tmp_path, fake_security):
    run_install(tmp_path, fake_security)
    fingerprint = installed_fingerprint(tmp_path)
    (tmp_path / "data/ca.pem").write_text("not a certificate")

    result = run_cli(tmp_path, fake_security, "uninstall")

    assert result.returncode == 0, result.stderr
    assert security_calls(fake_security[1])[-1].split()[3] == fingerprint
    assert not (tmp_path / "data").exists()


def test_uninstall_with_nothing_installed_leaves_env_untouched(tmp_path, fake_security):
    (tmp_path / ".env").write_text("TLS_CONFIGURATION=other\n")

    result = run_cli(tmp_path, fake_security, "uninstall")

    assert result.returncode == 0
    assert (tmp_path / ".env").read_text() == "TLS_CONFIGURATION=other\n"
    assert security_calls(fake_security[1]) == []


@pytest.fixture
def issued(tmp_path):
    now = datetime.now(UTC)
    ca, _ = module["ensure_ca"](tmp_path, now)
    module["ensure_site_certificate"](tmp_path, now)
    site = x509.load_pem_x509_certificate((tmp_path / "site/localhost.pem").read_bytes())
    return tmp_path, now, ca, site


def test_ca_is_five_years_with_critical_name_constraints(issued):
    _, _, ca, _ = issued

    assert ca.not_valid_after_utc - ca.not_valid_before_utc == timedelta(days=5 * 365, minutes=5)
    constraints = ca.extensions.get_extension_for_class(x509.NameConstraints)
    assert constraints.critical
    assert constraints.value.permitted_subtrees == [
        x509.DNSName("localhost"),
        x509.IPAddress(ipaddress.ip_network("127.0.0.1/32")),
        x509.IPAddress(ipaddress.ip_network("::1/128")),
    ]
    assert constraints.value.excluded_subtrees is None


def test_site_certificate_chains_to_ca_and_covers_exactly_three_names(issued):
    _, _, ca, site = issued

    site.verify_directly_issued_by(ca)
    assert site.not_valid_after_utc - site.not_valid_before_utc == timedelta(days=365, minutes=5)
    san = site.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
    assert san.get_values_for_type(x509.DNSName) == ["localhost"]
    assert san.get_values_for_type(x509.IPAddress) == [
        ipaddress.ip_address("127.0.0.1"),
        ipaddress.ip_address("::1"),
    ]
    assert isinstance(ca.public_key(), ec.EllipticCurvePublicKey)


def test_site_certificate_reissued_only_when_missing_or_near_expiry(issued):
    directory, now, _, site = issued
    path = directory / "site/localhost.pem"

    assert not module["ensure_site_certificate"](directory, now + timedelta(days=300))
    assert module["ensure_site_certificate"](directory, now + timedelta(days=340))
    assert path.read_bytes() != site.public_bytes(Encoding.PEM)
    path.unlink()
    assert module["ensure_site_certificate"](directory, now)


def test_site_certificate_without_a_readable_ca_stops_with_guidance(tmp_path):
    with pytest.raises(module["LocalTlsError"], match="CA is missing or unreadable"):
        module["issue_site_certificate"](tmp_path, datetime.now(UTC))

    assert not (tmp_path / "site").exists()


def test_site_certificate_refuses_a_ca_key_that_is_not_elliptic_curve(issued):
    directory, now, *_ = issued
    (directory / "ca-key.pem").write_bytes(
        Ed25519PrivateKey.generate().private_bytes(
            Encoding.PEM, PrivateFormat.PKCS8, NoEncryption()
        )
    )

    with pytest.raises(module["LocalTlsError"], match="CA is missing or unreadable"):
        module["issue_site_certificate"](directory, now)


def test_site_certificate_refuses_a_corrupt_ca_key(issued):
    directory, now, *_ = issued
    (directory / "ca-key.pem").write_text("not a key\n")

    with pytest.raises(module["LocalTlsError"], match="CA is missing or unreadable"):
        module["issue_site_certificate"](directory, now)


def test_secret_material_is_owner_only(issued):
    directory, *_ = issued

    def mode(path):
        return stat.S_IMODE(path.stat().st_mode)

    assert mode(directory) == 0o700
    assert mode(directory / "site") == 0o700
    assert mode(directory / "ca-key.pem") == 0o600
    assert mode(directory / "site/localhost-key.pem") == 0o600


WSL_ENV = {"WSL_DISTRO_NAME": "Ubuntu"}


@pytest.fixture
def fake_wsl(tmp_path):
    bin_dir = tmp_path / "wslbin"
    bin_dir.mkdir()
    log = tmp_path / "certutil.log"
    wslpath = bin_dir / "wslpath"
    wslpath.write_text(r"""#!/bin/sh
printf 'C:\\wsl\\%s\n' "$(basename "$2")"
""")
    certutil = bin_dir / "certutil.exe"
    certutil.write_text(
        '#!/bin/sh\nprintf "%s\\n" "$*" >> "$FAKE_SECURITY_LOG"\n'
        '[ "$2" = -verifystore ] && [ -z "$FAKE_CERTUTIL_TRUSTED" ] && exit 1\nexit 0\n'
    )
    for tool in (wslpath, certutil):
        tool.chmod(0o755)
    return bin_dir, log


def run_wsl(tmp_path, fake_wsl, command, *, trusted=False):
    extra = {**WSL_ENV, **({"FAKE_CERTUTIL_TRUSTED": "1"} if trusted else {})}
    return run_cli(tmp_path, fake_wsl, command, platform="Linux", extra_env=extra)


def test_wsl_install_trusts_windows_current_user_root_store_only(tmp_path, fake_wsl):
    result = run_wsl(tmp_path, fake_wsl, "install")

    assert result.returncode == 0, result.stderr
    (call,) = security_calls(fake_wsl[1])
    assert call == "-user -addstore Root C:\\wsl\\ca.pem"
    assert "docker compose up -d web" in result.stdout
    assert (tmp_path / "data/ca-key.pem").stat().st_mode & 0o077 == 0
    assert run_wsl(tmp_path, fake_wsl, "install").returncode == 0
    assert len(security_calls(fake_wsl[1])) == 1


@pytest.mark.parametrize("trusted", [True, False])
def test_wsl_status_checks_windows_current_user_root_store(tmp_path, fake_wsl, trusted):
    run_wsl(tmp_path, fake_wsl, "install")

    result = run_wsl(tmp_path, fake_wsl, "status", trusted=trusted)

    assert result.returncode == 0, result.stderr
    assert ("Trusted: yes" if trusted else "Trusted: no") in result.stdout
    verify = security_calls(fake_wsl[1])[-1].split()
    assert verify == ["-user", "-verifystore", "Root", installed_fingerprint(tmp_path)]


def test_wsl_uninstall_removes_only_this_ca_from_windows_store(tmp_path, fake_wsl):
    run_wsl(tmp_path, fake_wsl, "install")
    fingerprint = installed_fingerprint(tmp_path)

    result = run_wsl(tmp_path, fake_wsl, "uninstall")

    assert result.returncode == 0, result.stderr
    assert security_calls(fake_wsl[1])[-1].split() == ["-user", "-delstore", "Root", fingerprint]
    assert not (tmp_path / "data").exists()


def snapshot(directory):
    return sorted(str(p) for p in directory.rglob("*")) if directory.exists() else []


@pytest.mark.parametrize("with_ca", [True, False])
@pytest.mark.parametrize("command", ["install", "status", "uninstall"])
def test_wsl_without_interop_prints_manual_command_and_changes_nothing(
    tmp_path, fake_security, command, with_ca
):
    if with_ca and command != "install":
        module["ensure_ca"](tmp_path / "data", datetime.now(UTC))
    before = snapshot(tmp_path / "data")

    result = run_cli(tmp_path, fake_security, command, platform="Linux", extra_env=WSL_ENV)

    assert result.returncode != 0
    assert "certutil.exe -user" in result.stderr
    assert "Root" in result.stderr
    assert not (tmp_path / ".env").exists()
    assert snapshot(tmp_path / "data") == before


def test_wsl_install_without_certutil_prints_converted_ca_path(tmp_path, fake_wsl):
    (fake_wsl[0] / "certutil.exe").unlink()

    result = run_wsl(tmp_path, fake_wsl, "install")

    assert result.returncode != 0
    assert "certutil.exe -user -addstore Root C:\\wsl\\ca.pem" in result.stderr
    assert not (tmp_path / "data").exists()


def test_wsl_declined_trust_leaves_no_ca_files(tmp_path, fake_wsl):
    (fake_wsl[0] / "certutil.exe").write_text("#!/bin/sh\nexit 1\n")

    result = run_wsl(tmp_path, fake_wsl, "install")

    assert result.returncode != 0
    assert "certutil.exe -user -addstore Root" in result.stderr
    assert not (tmp_path / "data").exists()


def test_native_linux_stays_unsupported_with_manual_steps(tmp_path, fake_wsl):
    result = run_cli(tmp_path, fake_wsl, "install", platform="Linux")

    assert result.returncode != 0
    assert "docs/development.md" in result.stderr
    assert security_calls(fake_wsl[1]) == []
    assert not (tmp_path / "data").exists()


def run_configure(tmp_path, env_file):
    return subprocess.run(
        [sys.executable, str(SCRIPT), "configure", "--env-file", str(env_file)],
        capture_output=True,
        text=True,
        env={**os.environ, "LOCAL_TLS_DATA_DIR": str(tmp_path / "data")},
    )


def test_configure_without_ca_leaves_tls_unset_and_creates_nothing(tmp_path):
    env_file = tmp_path / ".env"

    result = run_configure(tmp_path, env_file)

    assert result.returncode == 0, result.stderr
    assert not env_file.exists()
    assert not (tmp_path / "data").exists()


def test_configure_ignores_untrusted_ca_and_unsets_stale_settings(tmp_path):
    module["ensure_ca"](tmp_path / "data", datetime.now(UTC))
    env_file = tmp_path / "stack.env"
    env_file.write_text("TLS_CONFIGURATION=stale\nLOCAL_TLS_CERT_DIR=stale\nOTHER=1\n")

    result = run_configure(tmp_path, env_file)

    assert result.returncode == 0, result.stderr
    assert env_file.read_text() == "OTHER=1\n"
    assert not (tmp_path / "data/site").exists()


def test_configure_with_ca_issues_certificate_and_sets_tls_without_trust_change(
    tmp_path, fake_security
):
    run_install(tmp_path, fake_security)
    site = tmp_path / "data/site"
    for path in site.iterdir():
        path.unlink()
    env_file = tmp_path / "stack.env"

    result = run_configure(tmp_path, env_file)

    assert result.returncode == 0, result.stderr
    assert sorted(p.name for p in site.iterdir()) == ["localhost-key.pem", "localhost.pem"]
    assert f"LOCAL_TLS_CERT_DIR='{site}'" in env_file.read_text()
    assert "TLS_CONFIGURATION=" in env_file.read_text()
    assert len(security_calls(fake_security[1])) == 1


def test_configure_reissues_certificate_within_thirty_days_of_expiry(tmp_path, fake_security):
    run_install(tmp_path, fake_security)
    directory = tmp_path / "data"
    module["issue_site_certificate"](directory, datetime.now(UTC) - timedelta(days=345))
    before = (directory / "site/localhost.pem").read_bytes()

    assert run_configure(tmp_path, tmp_path / "stack.env").returncode == 0

    assert (directory / "site/localhost.pem").read_bytes() != before


def test_setup_configures_tls_only_when_a_ca_exists(tmp_path, fake_security):
    docker = tmp_path / "docker"
    docker.write_text(f"#!{sys.executable}\nimport sys\nif 'psql' in sys.argv: print('0')\n")
    docker.chmod(0o700)

    def run_setup(name):
        config = tmp_path / name
        config.write_text("DATABASE_PASSWORD='synthetic-only'\n")
        subprocess.run(
            [sys.executable, str(ROOT / "scripts/setup.py"), "--env-file", str(config)],
            env={
                **os.environ,
                "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}",
                "LOCAL_TLS_DATA_DIR": str(tmp_path / "data"),
            },
            check=True,
            capture_output=True,
        )
        return config.read_text()

    assert "TLS_CONFIGURATION" not in run_setup("without.env")
    run_install(tmp_path, fake_security)
    configured = run_setup("with.env")
    assert "TLS_CONFIGURATION=" in configured
    assert f"LOCAL_TLS_CERT_DIR='{tmp_path / 'data/site'}'" in configured


@pytest.mark.skipif(not shutil.which("docker"), reason="docker CLI unavailable")
def test_rendered_compose_mounts_only_certificate_and_key_read_only(tmp_path, fake_security):
    run_install(tmp_path, fake_security)
    env_file = tmp_path / "stack.env"
    env_file.write_text(
        "DATABASE_PASSWORD=x\nSITE_ADDRESS=localhost\nPUBLIC_ORIGIN=https://localhost:8443\n"
    )
    assert run_configure(tmp_path, env_file).returncode == 0

    rendered = subprocess.run(
        ["docker", "compose", "--env-file", str(env_file), "config", "--format", "json"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    mounts = [
        v
        for v in json.loads(rendered)["services"]["web"]["volumes"]
        if v["target"] == "/etc/local-tls"
    ]

    assert [(m["source"], m["read_only"]) for m in mounts] == [(str(tmp_path / "data/site"), True)]
    assert sorted(p.name for p in (tmp_path / "data/site").iterdir()) == [
        "localhost-key.pem",
        "localhost.pem",
    ]


def test_wsl_configure_needs_no_windows_interop(tmp_path, fake_wsl):
    run_wsl(tmp_path, fake_wsl, "install")
    calls = security_calls(fake_wsl[1])
    (tmp_path / ".env").unlink()

    result = run_cli(
        tmp_path,
        (tmp_path / "nobin", fake_wsl[1]),
        "configure",
        platform="Linux",
        extra_env=WSL_ENV,
    )

    assert result.returncode == 0, result.stderr
    assert security_calls(fake_wsl[1]) == calls
    assert "LOCAL_TLS_CERT_DIR" in (tmp_path / ".env").read_text()
