"""Who may use the office. Routes, the menu stream and push delivery share these rules.

The worker uses this module too, so it doesn't import FastAPI. Routes state what they need with a
name from `office/dependencies.py`. See docs/reference/backend/access.md.
"""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from office.accounts.errors import (
    OfficeAccessEnded,
    PersonalPasswordRequired,
    SignInRequired,
    TemporaryPasswordExpired,
)
from office.accounts.models import Account, Grant, Installation, LoginSession, Membership, Role
from office.errors import DomainError


@dataclass(frozen=True)
class Member:
    """A signed-in colleague with an active office membership."""

    account: Account
    session: LoginSession
    roles: frozenset[Role]

    @property
    def id(self) -> UUID:
        return self.account.id


@dataclass(frozen=True)
class SignIn:
    """A valid sign-in and its account. The membership may be missing or have ended."""

    session: LoginSession
    account: Account
    membership: Membership | None
    roles: frozenset[Role]


def require_session(db: Session, token_hash: str, now: datetime) -> LoginSession:
    return load_sign_in(db, token_hash, now).session


def require_member(db: Session, token_hash: str, now: datetime) -> Member:
    """Return the member, who may still have a temporary password."""
    sign_in = load_sign_in(db, token_hash, now)
    check_membership(sign_in.membership)
    check_temporary_password(sign_in.account, now)
    return Member(sign_in.account, sign_in.session, sign_in.roles)


def require_office_access(db: Session, token_hash: str, now: datetime) -> Member:
    member = require_member(db, token_hash, now)
    if member.account.temporary_password_expires_at is not None:
        raise PersonalPasswordRequired
    return member


def has_office_access(db: Session, token_hash: str, now: datetime) -> bool:
    try:
        require_office_access(db, token_hash, now)
    except DomainError:
        return False
    return True


def check_membership(membership: Membership | None) -> None:
    if not membership or not membership.active:
        raise OfficeAccessEnded


def check_temporary_password(account: Account, now: datetime) -> None:
    expires_at = account.temporary_password_expires_at
    if expires_at is not None and expires_at <= now:
        raise TemporaryPasswordExpired


def take_office_lock(db: Session) -> None:
    """Make changes wait their turn until this transaction ends. See docs/adr/0002."""
    db.scalar(select(Installation).where(Installation.id == 1).with_for_update())


def load_sign_in(db: Session, token_hash: str, now: datetime) -> SignIn:
    """Check the sign-in and its account. The caller checks the membership."""
    rows = db.execute(
        select(LoginSession, Account, Membership, Grant.role)
        .join(Account, Account.id == LoginSession.account_id)
        .outerjoin(Membership, Membership.account_id == Account.id)
        .outerjoin(Grant, Grant.account_id == Membership.account_id)
        .where(LoginSession.token_hash == token_hash)
        # Without this, the check after the office lock would see the values from before the wait.
        .execution_options(populate_existing=True)
    ).all()
    if not rows:
        raise SignInRequired
    session, account, membership, _ = rows[0]
    if session.revoked_at or session.expires_at <= now or not account.enabled:
        raise SignInRequired
    roles = frozenset(Role(role) for *_, role in rows if role is not None)
    return SignIn(session, account, membership, roles)
