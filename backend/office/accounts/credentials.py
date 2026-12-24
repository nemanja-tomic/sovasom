"""Credential replacement always revokes every device session in the same transaction."""

import secrets

from argon2 import PasswordHasher
from sqlalchemy import select, update

from office import constants
from office.accounts.models import Account, LoginSession

passwords = PasswordHasher()


def lock_account(db, account_id):
    return db.scalar(
        select(Account)
        .where(Account.id == account_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


def revoke_sessions(db, account_id, now):
    db.execute(
        update(LoginSession).where(LoginSession.account_id == account_id).values(revoked_at=now)
    )


def temporary_credentials(db, account, now):
    temporary = secrets.token_urlsafe(24)
    account.password_hash = passwords.hash(temporary)
    account.temporary_password_expires_at = now + constants.TEMPORARY_PASSWORD_LIFETIME
    revoke_sessions(db, account.id, now)
    return temporary
