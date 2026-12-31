"""Calls office/accounts/access.py directly: real PostgreSQL, no HTTP."""

import subprocess
import sys
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, update
from sqlalchemy.orm import Session

from office.accounts.access import (
    has_office_access,
    require_member,
    require_office_access,
    require_session,
)
from office.accounts.errors import (
    OfficeAccessEnded,
    PersonalPasswordRequired,
    SignInRequired,
    TemporaryPasswordExpired,
)
from office.accounts.models import Account, Grant, LoginSession, Membership, Role
from office.errors import DomainError

NOW = datetime(2026, 11, 23, 9, 0, tzinfo=UTC)
MOMENT = timedelta(microseconds=1)
TOKEN = "a" * 64

REVOKED = update(LoginSession).values(revoked_at=NOW)
SIGN_IN_EXPIRED = update(LoginSession).values(expires_at=NOW)
SIGN_IN_ABOUT_TO_EXPIRE = update(LoginSession).values(expires_at=NOW + MOMENT)
DISABLED = update(Account).values(enabled=False)
MEMBERSHIP_ENDED = update(Membership).values(active=False)
TEMPORARY = update(Account).values(temporary_password_expires_at=NOW + MOMENT)
TEMPORARY_EXPIRED = update(Account).values(temporary_password_expires_at=NOW)


def add_member(db, token_hash, *roles):
    account = Account(
        email=f"{token_hash[:8]}@example.com", display_name="Test member", password_hash="unused"
    )
    db.add(account)
    db.flush()
    db.add(Membership(account_id=account.id))
    db.flush()
    db.add_all(Grant(account_id=account.id, role=role) for role in roles)
    db.add(
        LoginSession(
            token_hash=token_hash,
            account_id=account.id,
            csrf_hash="unused",
            created_at=NOW - timedelta(days=1),
            expires_at=NOW + timedelta(days=1),
        )
    )
    db.commit()
    return account.id


def refusal(rule, db):
    """The error that the rule raises, or None when it lets the person through."""
    try:
        rule(db, TOKEN, NOW)
    except DomainError as error:
        return type(error)
    return None


@pytest.mark.parametrize(
    ("changes", "session", "member", "office_access"),
    [
        pytest.param([], None, None, None, id="nothing wrong"),
        pytest.param([SIGN_IN_ABOUT_TO_EXPIRE], None, None, None, id="sign-in about to expire"),
        pytest.param([delete(LoginSession)], *[SignInRequired] * 3, id="unknown sign-in"),
        pytest.param([REVOKED], *[SignInRequired] * 3, id="revoked sign-in"),
        pytest.param([SIGN_IN_EXPIRED], *[SignInRequired] * 3, id="expired sign-in"),
        pytest.param([delete(Account)], *[SignInRequired] * 3, id="deleted account"),
        pytest.param([DISABLED], *[SignInRequired] * 3, id="disabled account"),
        pytest.param([delete(Membership)], None, *[OfficeAccessEnded] * 2, id="no membership"),
        pytest.param([MEMBERSHIP_ENDED], None, *[OfficeAccessEnded] * 2, id="ended membership"),
        pytest.param(
            [TEMPORARY_EXPIRED],
            None,
            *[TemporaryPasswordExpired] * 2,
            id="expired temporary password",
        ),
        pytest.param([TEMPORARY], None, None, PersonalPasswordRequired, id="temporary password"),
        # Several rules fail, and the first one decides the error.
        pytest.param(
            [REVOKED, MEMBERSHIP_ENDED, TEMPORARY_EXPIRED],
            *[SignInRequired] * 3,
            id="sign-in before membership",
        ),
        pytest.param(
            [DISABLED, MEMBERSHIP_ENDED, TEMPORARY_EXPIRED],
            *[SignInRequired] * 3,
            id="account before membership",
        ),
        pytest.param(
            [MEMBERSHIP_ENDED, TEMPORARY_EXPIRED],
            None,
            *[OfficeAccessEnded] * 2,
            id="membership before expired temporary password",
        ),
        pytest.param(
            [MEMBERSHIP_ENDED, TEMPORARY],
            None,
            *[OfficeAccessEnded] * 2,
            id="membership before temporary password",
        ),
    ],
)
def test_the_first_rule_that_fails_decides_the_error(db, changes, session, member, office_access):
    add_member(db, TOKEN)
    for change in changes:
        db.execute(change)
    assert refusal(require_session, db) is session
    assert refusal(require_member, db) is member
    assert refusal(require_office_access, db) is office_access
    assert has_office_access(db, TOKEN, NOW) is (office_access is None)


@pytest.mark.parametrize("roles", [[], [Role.MENU_MAINTAINER], list(Role)])
def test_a_member_has_their_own_account_sign_in_and_roles(db, roles):
    account_id = add_member(db, TOKEN, *roles)
    add_member(db, "b" * 64, Role.ADMINISTRATOR)
    for rule in (require_member, require_office_access):
        member = rule(db, TOKEN, NOW)
        assert (member.id, member.account.id) == (account_id, account_id)
        assert member.session.token_hash == TOKEN
        assert member.roles == set(roles)


def test_the_rules_read_what_others_saved_since_the_last_check(db):
    account_id = add_member(db, TOKEN, Role.ADMINISTRATOR)
    before = require_office_access(db, TOKEN, NOW)
    with Session(db.get_bind()) as other:
        other.execute(delete(Grant).where(Grant.account_id == account_id))
        other.execute(
            update(Account).where(Account.id == account_id).values(display_name="Renamed")
        )
        other.commit()
        after = require_office_access(db, TOKEN, NOW)
        assert (after.roles, after.account.display_name) == (frozenset(), "Renamed")
        assert before.roles == {Role.ADMINISTRATOR}
        for change, error in [
            (TEMPORARY, PersonalPasswordRequired),
            (MEMBERSHIP_ENDED, OfficeAccessEnded),
            (REVOKED, SignInRequired),
        ]:
            other.execute(change)
            other.commit()
            assert refusal(require_office_access, db) is error


def test_the_access_rules_do_not_import_fastapi():
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "import sys, office.accounts.access; print('fastapi' in sys.modules)",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout.strip() == "False"
