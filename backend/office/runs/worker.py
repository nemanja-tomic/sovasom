import time
from datetime import UTC, datetime

from office.config import Settings
from office.database import session_factory
from office.notifications.delivery import WebPushTransport, deliver_pending
from office.runs.lifecycle import close_due_runs


def main():
    settings = Settings()
    sessions = session_factory(settings.database_url)
    transport = WebPushTransport(settings)
    while True:
        with sessions() as db:
            close_due_runs(db, datetime.now(UTC))
        deliver_pending(sessions, datetime.now(UTC), transport, clock=lambda: datetime.now(UTC))
        time.sleep(1)


if __name__ == "__main__":
    main()
