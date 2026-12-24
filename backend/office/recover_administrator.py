"""Explicit operator-only recovery for the sole active office administrator."""

import argparse
import json
import sys
from datetime import UTC, datetime

from sqlalchemy import select

from office.accounts.credentials import lock_account, temporary_credentials
from office.accounts.models import Account, Grant, Installation, Membership
from office.config import Settings
from office.logs import configure_logging
from office.runtime import open_sessions


def main():
    configure_logging()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True, help="Existing sole administrator login email")
    args = parser.parse_args()
    try:
        with open_sessions(Settings()) as sessions, sessions.begin() as db:
            if not db.scalar(select(Installation).where(Installation.id == 1).with_for_update()):
                raise ValueError("Office is not initialized.")
            administrators = list(
                db.scalars(
                    select(Account)
                    .join(Membership)
                    .join(Grant)
                    .where(Grant.role == "administrator", Membership.active, Account.enabled)
                )
            )
            if len(administrators) != 1 or administrators[0].email != args.email.strip().casefold():
                raise ValueError("Recovery requires the existing sole active administrator.")
            account = lock_account(db, administrators[0].id)
            temporary = temporary_credentials(db, account, datetime.now(UTC))
            result = {
                "temporary_password": temporary,
                "expires_at": account.temporary_password_expires_at.isoformat(),
            }
        print(json.dumps(result))
    except Exception:  # noqa: BLE001 - fixed message; errors can contain credentials
        print(
            "Recovery failed. Check the existing sole administrator and database configuration.",
            file=sys.stderr,
        )
        raise SystemExit(1) from None
