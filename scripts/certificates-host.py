"""Export private ACME state or atomically install a controller-issued certificate."""

import argparse
import base64
import fcntl
import json
import os
import ssl
import subprocess
import sys
import tempfile
import uuid
from pathlib import Path


def install(root, payload):
    tls = root / "tls/served"
    tls.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=tls) as directory:
        staged = Path(directory)
        certificate = staged / "fullchain.pem"
        key = staged / "privkey.pem"
        certificate.write_text(payload["certificate"])
        key.write_text(payload["key"])
        certificate.chmod(0o600)
        key.chmod(0o600)
        ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER).load_cert_chain(certificate, key)
        state = base64.b64decode(payload["state"], validate=True)
        version = tls / uuid.uuid4().hex
        staged.rename(version)
        pointer = tls / "current.next"
        previous = (tls / "current").readlink() if (tls / "current").is_symlink() else None
        pointer.symlink_to(version.name, target_is_directory=True)
        pointer.replace(tls / "current")
        temporary = root / "tls/acme.next"
        temporary.write_bytes(state)
        temporary.chmod(0o600)
        temporary.replace(root / "tls/acme.tar.gz")
    # New installations may not yet have a web container. Existing containers
    # reload the same Caddyfile, which reads the atomically replaced PEM pair.
    if (root / "active.json").exists():
        try:
            subprocess.run(
                [
                    "docker",
                    "exec",
                    "office-web-1",
                    "caddy",
                    "reload",
                    "--config",
                    "/etc/caddy/Caddyfile",
                    "--force",
                ],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        except subprocess.CalledProcessError:
            if previous is not None:
                pointer.symlink_to(previous, target_is_directory=True)
                pointer.replace(tls / "current")
            raise


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("operation", choices=["export", "install"])
    args = parser.parse_args()
    os.umask(0o077)
    root = args.root.resolve()
    with (root / "host.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if (root / "maintenance").exists():
            raise ValueError("Host is in maintenance")
        if args.operation == "export":
            state = root / "tls/acme.tar.gz"
            if state.exists():
                sys.stdout.buffer.write(state.read_bytes())
        else:
            install(root, json.load(sys.stdin))


if __name__ == "__main__":
    main()
