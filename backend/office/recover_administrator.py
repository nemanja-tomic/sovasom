"""Explicit operator-only recovery for the sole active office administrator."""

import argparse
import json
import sys
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.access import take_office_lock
from office.accounts.credentials import lock_account, temporary_credentials
from office.accounts.models import Account, Grant, Installation, Membership, Role
from office.config import Settings
from office.logs import configure_logging
from office.runtime import open_sessions


def recover(db: Session, email: str) -> dict[str, str]:
    take_office_lock(db)
    if not db.get(Installation, 1):
        raise ValueError("Office is not initialized.")
    administrators = list(
        db.scalars(
            select(Account)
            .join(Membership)
            .join(Grant)
            .where(Grant.role == Role.ADMINISTRATOR, Membership.active, Account.enabled)
        )
    )
    if len(administrators) != 1 or administrators[0].email != email.strip().casefold():
        raise ValueError("Recovery requires the existing sole active administrator.")
    account = lock_account(db, administrators[0].id)
    temporary = temporary_credentials(db, account, datetime.now(UTC))
    return {
        "temporary_password": temporary,
        "expires_at": account.temporary_password_expires_at.isoformat(),
    }


def main():
    configure_logging()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--email", required=True, help="Existing sole administrator login email")
    args = parser.parse_args()
    try:
        with open_sessions(Settings()) as sessions, sessions.begin() as db:
            result = recover(db, args.email)
        print(json.dumps(result))
    except Exception:  # noqa: BLE001 - fixed message; errors can contain credentials
        print(
            "Recovery failed. Check the existing sole administrator and database configuration.",
            file=sys.stderr,
        )
        raise SystemExit(1) from None
