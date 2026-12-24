"""Renew DNS-validated TLS on a controller with temporary AWS credentials."""

import argparse
import base64
import io
import json
import os
import re
import shlex
import subprocess
import tarfile
import tempfile
from pathlib import Path

from backup import Transfer

IMAGE = "certbot/dns-route53:v5.10.0"


def renew(transfer, hostname):
    if not re.fullmatch(r"[a-z0-9]+(?:[.-][a-z0-9]+)+", hostname):
        raise ValueError("Public hostname required")
    helper = Path(__file__).with_name("certificates-host.py").read_text()
    command = shlex.join(
        [
            "uv",
            "run",
            "--frozen",
            "python",
            "-c",
            helper,
            "--root",
            transfer.config["directory"],
        ]
    )
    command = f"cd {shlex.quote(transfer.config['directory'] + '/current')} && {command}"
    state = transfer.remote(command + " export", stdout=subprocess.PIPE).stdout
    with tempfile.TemporaryDirectory(prefix="office-acme-") as directory:
        root = Path(directory)
        root.chmod(0o700)
        if state:
            with tarfile.open(fileobj=io.BytesIO(state)) as archive:
                archive.extractall(root, filter="data")
        config = root / "config"
        config.mkdir(exist_ok=True)
        # AWS values are forwarded by name, never embedded in argv or persisted on the host.
        args = ["docker", "run", "--rm", "--user", f"{os.getuid()}:{os.getgid()}"]
        for key in (
            "AWS_ACCESS_KEY_ID",
            "AWS_SECRET_ACCESS_KEY",
            "AWS_SESSION_TOKEN",
            "AWS_REGION",
        ):
            if os.environ.get(key):
                args.extend(["-e", key])
        ca_bundle = os.environ.get("AWS_CA_BUNDLE")
        if ca_bundle:
            args.extend(["-v", f"{ca_bundle}:/run/secrets/acme-ca.pem:ro"])
            for key in ("AWS_CA_BUNDLE", "REQUESTS_CA_BUNDLE", "SSL_CERT_FILE"):
                args.extend(["-e", f"{key}=/run/secrets/acme-ca.pem"])
        args.extend(
            [
                "-v",
                f"{config}:/etc/letsencrypt",
                IMAGE,
                "certonly",
                "--dns-route53",
                "--non-interactive",
                "--agree-tos",
                "--register-unsafely-without-email",
                "--keep-until-expiring",
                "--cert-name",
                "office",
                "-d",
                hostname,
                "--work-dir",
                "/etc/letsencrypt/work",
                "--logs-dir",
                "/etc/letsencrypt/logs",
            ]
        )
        subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode="w:gz") as archive:
            archive.add(config, arcname="config")
        live = config / "live/office"
        payload = {
            "state": base64.b64encode(stream.getvalue()).decode(),
            "certificate": (live / "fullchain.pem").read_text(),
            "key": (live / "privkey.pem").read_text(),
        }
        transfer.remote(
            command + " install", input=json.dumps(payload).encode(), stdout=subprocess.DEVNULL
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, required=True)
    parser.add_argument("--hostname", required=True)
    args = parser.parse_args()
    os.umask(0o077)
    renew(Transfer(json.loads(args.config.read_text())), args.hostname)
    print("DNS certificate renewed and installed.")


if __name__ == "__main__":
    try:
        main()
    except Exception:  # noqa: BLE001 - fixed message; errors can contain private host config
        raise SystemExit(
            "Certificate renewal failed; inspect private controller/host configuration."
        ) from None
