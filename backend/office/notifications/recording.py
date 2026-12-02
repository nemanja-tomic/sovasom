"""Explicit isolated-test worker; never contacts an external push service.

Run against a disposable database with --output pointing to ignored local evidence.
The ordinary production worker always uses WebPushTransport.
"""

import argparse
import json
import time
from datetime import UTC, datetime
from pathlib import Path

from office.config import Settings
from office.database import session_factory
from office.notifications.delivery import deliver_pending
from office.runs.lifecycle import close_due_runs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    sessions = session_factory(Settings().database_url)

    def record(subscription, payload, ttl):
        with args.output.open("a") as output:
            output.write(
                json.dumps(
                    {"subscription_id": str(subscription.id), "payload": payload, "ttl": ttl}
                )
                + "\n"
            )
        return 201

    while True:
        now = datetime.now(UTC)
        with sessions() as db:
            close_due_runs(db, now)
        deliver_pending(sessions, now, record, clock=lambda: datetime.now(UTC))
        time.sleep(1)


if __name__ == "__main__":
    main()
