import secrets

from argon2.exceptions import VerificationError
from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from office import constants
from office.accounts.access import check_membership, check_temporary_password
from office.accounts.cookies import CSRF_COOKIE, SESSION_COOKIE, digest
from office.accounts.credentials import lock_account, passwords, revoke_sessions
from office.accounts.errors import (
    CurrentPasswordIncorrect,
    PasswordUnchanged,
    SignInRequired,
    TemporaryPasswordReused,
    WrongCredentials,
)
from office.accounts.models import Account, LoginSession, Membership
from office.accounts.profiles import DisplayNameValue, account_profile
from office.clock import ClockFunction
from office.dependencies import (
    Clock,
    CurrentSession,
    Db,
    LockedMember,
    OfficeMember,
    SignedInMember,
)

router = APIRouter(prefix="/api")
# Equal-cost verification for unknown email addresses; no usable account credential.
dummy_hash = passwords.hash(secrets.token_urlsafe(32))


def profile(account: Account, csrf: str, db: Session) -> dict:
    return {
        "account": account_profile(account, db),
        "requires_password_setup": account.temporary_password_expires_at is not None,
        "csrf_token": csrf,
    }


def cookie(response: Response, name: str, value: str, max_age: int):
    response.set_cookie(
        name, value, max_age=max_age, secure=True, httponly=True, samesite="strict", path="/"
    )


def session_csrf(
    request: Request,
    response: Response,
    session: LoginSession,
    db: Session,
    clock: ClockFunction,
) -> str:
    token = request.cookies.get(CSRF_COOKIE, "")
    if not secrets.compare_digest(session.csrf_hash, digest(token)):
        # A cross-site top-level CSRF navigation can replace the Strict cookie
        # while omitting the session. Repair its binding on authenticated return.
        token = secrets.token_urlsafe(32)
        repaired = db.scalar(
            update(LoginSession)
            .where(LoginSession.token_hash == session.token_hash, LoginSession.revoked_at.is_(None))
            .values(csrf_hash=digest(token))
            .returning(LoginSession.token_hash)
        )
        if repaired is None:
            raise SignInRequired
        remaining = int((session.expires_at - clock()).total_seconds())
        cookie(response, CSRF_COOKIE, token, max(0, remaining))
    return token


@router.get("/auth/csrf")
def csrf(request: Request, response: Response, clock: Clock, db: Db):
    session = db.get(LoginSession, digest(request.cookies.get(SESSION_COOKIE, "")))
    if session and not session.revoked_at and session.expires_at > clock():
        return {"csrf_token": session_csrf(request, response, session, db, clock)}
    token = secrets.token_urlsafe(32)
    cookie(response, CSRF_COOKIE, token, 3600)
    return {"csrf_token": token}


class Credentials(BaseModel):
    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=1024, repr=False)


@router.post("/auth/login")
def login(
    credentials: Credentials,
    request: Request,
    response: Response,
    clock: Clock,
    db: Db,
):
    account = db.scalar(
        select(Account)
        .where(Account.email == credentials.email.strip().casefold())
        .with_for_update()
    )
    try:
        passwords.verify(account.password_hash if account else dummy_hash, credentials.password)
    except VerificationError:
        raise WrongCredentials from None
    if not account or not account.enabled:
        raise WrongCredentials
    check_membership(db.get(Membership, account.id))
    now = clock()
    check_temporary_password(account, now)
    if old_token := request.cookies.get(SESSION_COOKIE):
        db.execute(
            update(LoginSession)
            .where(LoginSession.token_hash == digest(old_token))
            .values(revoked_at=now)
        )
    token, csrf_token = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    db.add(
        LoginSession(
            token_hash=digest(token),
            account_id=account.id,
            csrf_hash=digest(csrf_token),
            created_at=now,
            expires_at=now + constants.SESSION_LIFETIME,
        )
    )
    max_age = int(constants.SESSION_LIFETIME.total_seconds())
    cookie(response, SESSION_COOKIE, token, max_age)
    cookie(response, CSRF_COOKIE, csrf_token, max_age)
    return profile(account, csrf_token, db)


@router.get("/auth/session")
def session_info(
    request: Request,
    response: Response,
    clock: Clock,
    actor: SignedInMember,
    db: Db,
):
    token = session_csrf(request, response, actor.session, db, clock)
    return profile(actor.account, token, db)


@router.post("/auth/logout", status_code=204)
def logout(
    clock: Clock,
    response: Response,
    session: CurrentSession,
    db: Db,
):
    db.execute(
        update(LoginSession)
        .where(LoginSession.token_hash == session.token_hash)
        .values(revoked_at=clock())
    )
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)


@router.get("/office/home")
def home(actor: OfficeMember):
    return {"active_run": None, "history": []}


class PersonalPassword(BaseModel):
    password: str = Field(min_length=12, max_length=1024, repr=False)


@router.post("/auth/setup-password", status_code=204)
def setup_password(
    values: PersonalPassword,
    clock: Clock,
    response: Response,
    actor: SignedInMember,
    db: Db,
):
    # Serialize replacement with login and other setup attempts for this account.
    account = db.scalar(
        select(Account)
        .where(Account.id == actor.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not account:
        raise SignInRequired
    db.refresh(actor.session)
    if actor.session.revoked_at or account.temporary_password_expires_at is None:
        raise SignInRequired
    check_temporary_password(account, clock())
    try:
        passwords.verify(account.password_hash, values.password)
    except VerificationError:
        pass
    else:
        raise TemporaryPasswordReused
    account.password_hash = passwords.hash(values.password)
    account.temporary_password_expires_at = None
    db.execute(
        update(LoginSession).where(LoginSession.account_id == account.id).values(revoked_at=clock())
    )
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)


class DisplayName(BaseModel):
    display_name: DisplayNameValue


@router.post("/account/profile")
def edit_profile(
    values: DisplayName,
    actor: LockedMember,
    db: Db,
):
    actor.account.display_name = values.display_name
    return account_profile(actor.account, db)


class PasswordChange(PersonalPassword):
    current_password: str = Field(min_length=1, max_length=1024, repr=False)


@router.post("/account/password", status_code=204)
def change_password(
    values: PasswordChange,
    clock: Clock,
    response: Response,
    actor: LockedMember,
    db: Db,
):
    account = lock_account(db, actor.id)
    db.refresh(actor.session)
    if actor.session.revoked_at:
        raise SignInRequired
    try:
        passwords.verify(account.password_hash, values.current_password)
    except VerificationError:
        raise CurrentPasswordIncorrect from None
    if values.password == values.current_password:
        raise PasswordUnchanged
    account.password_hash = passwords.hash(values.password)
    revoke_sessions(db, account.id, clock())
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)
