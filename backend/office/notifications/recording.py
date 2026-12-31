"""Explicit isolated-test worker; never contacts an external push service.

Run against a disposable database with --output pointing to ignored local evidence.
The ordinary production worker always uses WebPushTransport.
"""

import argparse
import json
from pathlib import Path

from office.config import Settings
from office.logs import configure_logging
from office.notifications.delivery import Target
from office.worker_loop import serve


def main():
    configure_logging()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()

    def record(target: Target, payload: dict[str, str], ttl: int) -> int:
        with args.output.open("a") as output:
            output.write(
                json.dumps({"subscription_id": str(target.id), "payload": payload, "ttl": ttl})
                + "\n"
            )
        return 201

    serve("office-recording-worker", Settings(), record)
