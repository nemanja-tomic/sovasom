"""Transport setup inputs from GitHub secrets via pinned SSH, never via source archive."""

import json
import os
import shlex
import subprocess
import sys
import tempfile
from pathlib import Path

from backup import BackupError, Transfer

os.umask(0o077)
stage = "configuration"
try:
    transfer = Transfer(json.loads(Path(sys.argv[1]).read_text()))
    directory = transfer.config["directory"] + "/tools"
    with tempfile.TemporaryFile() as archive:
        stage = "source archive"
        subprocess.run(
            ["git", "archive", "HEAD"], stdout=archive, stderr=subprocess.DEVNULL, check=True
        )
        archive.seek(0)
        stage = "source upload"
        transfer.remote(
            f"umask 077; mkdir -p {shlex.quote(directory)} && "
            f"tar -xf - -C {shlex.quote(directory)}",
            stdin=archive,
        )
    print("Source upload completed.", flush=True)
    stage = "provisioning"
    command = shlex.join(
        [
            "uv",
            "run",
            "--frozen",
            "python",
            "scripts/provision-host.py",
            "--root",
            transfer.config["directory"],
        ]
    )
    transfer.remote(
        f"cd {shlex.quote(directory)} && {command}", input=os.environ["SETUP_JSON"].encode()
    )
    print("Host provisioning completed.", flush=True)
except Exception as error:  # noqa: BLE001 - fixed message; errors can contain private inputs
    detail = f" {error}" if isinstance(error, BackupError) else ""
    print(
        f"Host configuration failed during {stage}; inspect private setup inputs and SSH access."
        f"{detail}",
        file=sys.stderr,
    )
    sys.exit(1)
