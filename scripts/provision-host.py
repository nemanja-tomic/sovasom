"""Run on the intended mini over verified SSH; JSON setup inputs arrive on stdin."""

import argparse
import json
import os
import platform
import plistlib
import re
import subprocess
import sys
from pathlib import Path

from dotenv import dotenv_values
from push_configuration import FIELDS as PUSH_FIELDS
from push_configuration import push_configuration


def main():  # noqa: C901
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    args = parser.parse_args()
    os.umask(0o077)
    root = args.root.resolve()
    if platform.system() != "Darwin" or platform.machine() != "x86_64":
        raise ValueError("This installation targets an Intel macOS mini")
    # Execute through SSH as the same logged-in user that owns Docker Desktop.
    subprocess.run(["docker", "compose", "version"], check=True, stdout=subprocess.DEVNULL)
    info = json.loads(subprocess.check_output(["docker", "info", "--format", "{{json .}}"]))
    if info["OSType"] != "linux" or info["Architecture"] not in {"x86_64", "amd64"}:
        raise ValueError("Linux amd64 Desktop context required")
    if info["NCPU"] < 2 or info["MemTotal"] < 4 * 1024**3:
        raise ValueError("Allocate at least two CPUs and 4 GiB to Desktop")
    values = json.load(sys.stdin)
    if type(values.get("dns_tls", False)) is not bool:
        raise ValueError("dns_tls must be a boolean")
    ports = {
        key: values.get(key, default)
        for key, default in (("http_port", 80), ("https_port", 443), ("public_https_port", 443))
    }
    if any(type(port) is not int or not 1 <= port <= 65535 for port in ports.values()):
        raise ValueError("Ports must be integers from 1 to 65535")
    if ports["http_port"] == ports["https_port"]:
        raise ValueError("HTTP and HTTPS host ports must differ")
    lan_port = values.get("lan_https_port")
    if lan_port is not None:
        if type(lan_port) is not int or not 1 <= lan_port <= 65535:
            raise ValueError("LAN HTTPS port must be an integer from 1 to 65535")
        if lan_port in (ports["http_port"], ports["https_port"]):
            raise ValueError("LAN HTTPS port must differ from the HTTP and HTTPS host ports")
    hostname = values["hostname"]
    if not re.fullmatch(r"[a-z0-9]+(?:[.-][a-z0-9]+)+", hostname):
        raise ValueError("Public hostname required")
    password = values["database_password"]
    if len(password) < 32 or "\n" in password:
        raise ValueError("Use a generated single-line password of at least 32 characters")
    push = push_configuration(values)
    runtime_file = root / "runtime.env"
    previous = dotenv_values(runtime_file, interpolate=False) if runtime_file.exists() else {}
    old_push = {
        field: previous[field.upper()] for field in PUSH_FIELDS if previous.get(field.upper())
    }
    old_push = push_configuration(old_push)
    if push and old_push and push["vapid_private_key"] != old_push["vapid_private_key"]:
        raise ValueError("Reuse the configured VAPID pair; rotation needs subscription migration.")
    push = push or old_push
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    root.chmod(0o700)
    secret = root / "database-password"
    if secret.exists() and secret.read_text() != password:
        raise ValueError("Use coordinated role-password rotation; setup cannot reset PostgreSQL")
    if not secret.exists():
        secret.write_text(password)
    # Directory restricts host traversal; container UID 10001 must read the bind mount.
    secret.chmod(0o444)
    public_port = ports["public_https_port"]
    origin = f"https://{hostname}" + (f":{public_port}" if public_port != 443 else "")
    tls_configuration = (
        "tls /etc/caddy/tls/current/fullchain.pem /etc/caddy/tls/current/privkey.pem"
        if values.get("dns_tls", False)
        else ""
    )
    (root / "tls").mkdir(mode=0o700, exist_ok=True)
    (root / "tls/served").mkdir(mode=0o700, exist_ok=True)
    runtime_file.write_text(
        f"SITE_ADDRESS={hostname}\nPUBLIC_ORIGIN={origin}\n"
        f"HTTP_PORT={ports['http_port']}\nHTTPS_PORT={ports['https_port']}\n"
        f"TLS_CONFIGURATION={tls_configuration}\n"
        + (f"LAN_HTTPS_ADDRESS=0.0.0.0\nLAN_HTTPS_PORT={lan_port}\n" if lan_port else "")
        + "".join(f"{field.upper()}={value}\n" for field, value in push.items())
    )
    runtime_file.chmod(0o600)
    if "bootstrap" in values and not (root / "active.json").exists():
        (root / "bootstrap.json").write_text(json.dumps(values["bootstrap"]))
    (root / "backup-recipient.txt").write_text(values["backup_recipient"])
    # Recovery waits for Desktop's user login item and retries every 30 seconds.
    executable = str(Path(sys.executable).resolve())
    helper = Path(__file__).with_name("recover-host.py").resolve()
    destination = Path.home() / "Library/LaunchAgents/com.office.recovery.plist"
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(
        plistlib.dumps(
            {
                "Label": "com.office.recovery",
                "RunAtLoad": True,
                "StartInterval": 30,
                "ProgramArguments": [executable, str(helper), "--root", str(root)],
                "EnvironmentVariables": {"PATH": os.environ["PATH"]},
            }
        )
    )
    print("Configuration written. Load the LaunchAgent; complete private acceptance evidence.")


if __name__ == "__main__":
    try:
        main()
    except Exception:  # noqa: BLE001 - fixed message; errors can contain private inputs
        print(
            "Host setup failed; verify compatibility, Desktop context and private inputs.",
            file=sys.stderr,
        )
        sys.exit(1)
