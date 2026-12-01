import time
from datetime import UTC, datetime

from office.config import Settings
from office.database import session_factory
from office.runs.lifecycle import close_due_runs


def main():
    sessions = session_factory(Settings().database_url)
    while True:
        with sessions() as db:
            close_due_runs(db, datetime.now(UTC))
        time.sleep(1)


if __name__ == "__main__":
    main()
