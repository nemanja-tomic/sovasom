import hashlib
import secrets
from typing import Annotated

from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from office import constants
from office.accounts.credentials import passwords
from office.accounts.errors import (
    CsrfRejected,
    CurrentPasswordIncorrect,
    OfficeAccessEnded,
    OfficeAccessUnavailable,
    PasswordUnchanged,
    PersonalPasswordRequired,
    SignInRequired,
    TemporaryPasswordExpired,
    TemporaryPasswordReused,
    WrongCredentials,
)
from office.accounts.models import Account, Installation, LoginSession, Membership
from office.accounts.profiles import DisplayNameValue, account_profile
from office.dependencies import Db

router = APIRouter(prefix="/api")
SESSION_COOKIE = "__Host-office_session"
CSRF_COOKIE = "__Host-office_csrf"
# Equal-cost verification for unknown email addresses; no usable account credential.
dummy_hash = passwords.hash(secrets.token_urlsafe(32))


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def current_session(request: Request, db: Db) -> LoginSession:
    token = request.cookies.get(SESSION_COOKIE, "")
    session = db.get(LoginSession, digest(token)) if token else None
    if not session or session.revoked_at or session.expires_at <= request.app.state.now():
        raise SignInRequired
    account = db.get(Account, session.account_id)
    if not account or not account.enabled:
        raise SignInRequired
    if request.method not in {"GET", "HEAD", "OPTIONS"} and not secrets.compare_digest(
        session.csrf_hash, digest(request.cookies.get(CSRF_COOKIE, ""))
    ):
        raise CsrfRejected
    return session


def check_temporary_expiry(account: Account, request: Request):
    if (
        account.temporary_password_expires_at is not None
        and account.temporary_password_expires_at <= request.app.state.now()
    ):
        raise TemporaryPasswordExpired


def authenticated_member(
    request: Request,
    session: Annotated[LoginSession, Depends(current_session)],
    db: Db,
) -> Account:
    membership = db.get(Membership, session.account_id)
    account = db.get(Account, session.account_id, populate_existing=True)
    if not account or not account.enabled:
        raise SignInRequired
    if not membership or not membership.active:
        raise OfficeAccessEnded
    check_temporary_expiry(account, request)
    return account


def office_member(
    account: Annotated[Account, Depends(authenticated_member)],
) -> Account:
    if account.temporary_password_expires_at is not None:
        raise PersonalPasswordRequired
    return account


def locked_office_member(
    request: Request,
    member: Annotated[Account, Depends(office_member)],
    db: Db,
    cookie_session: Annotated[LoginSession, Depends(current_session)],
):
    # Serialize permission-sensitive writes and recheck access after acquiring the lock.
    db.scalar(select(Installation).where(Installation.id == 1).with_for_update())
    session = db.get(LoginSession, cookie_session.token_hash, populate_existing=True)
    if not session or session.revoked_at or session.expires_at <= request.app.state.now():
        raise SignInRequired
    account = db.get(Account, member.id, populate_existing=True)
    if not account or not account.enabled:
        raise SignInRequired
    membership = db.get(Membership, account.id, populate_existing=True)
    if not membership or not membership.active or account.temporary_password_expires_at:
        raise OfficeAccessUnavailable
    return account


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


def session_csrf(request: Request, response: Response, session: LoginSession, db: Session) -> str:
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
        remaining = int((session.expires_at - request.app.state.now()).total_seconds())
        cookie(response, CSRF_COOKIE, token, max(0, remaining))
    return token


@router.get("/auth/csrf")
def csrf(request: Request, response: Response, db: Db):
    session = db.get(LoginSession, digest(request.cookies.get(SESSION_COOKIE, "")))
    if session and not session.revoked_at and session.expires_at > request.app.state.now():
        return {"csrf_token": session_csrf(request, response, session, db)}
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
    membership = db.get(Membership, account.id)
    if not membership or not membership.active:
        raise OfficeAccessEnded
    check_temporary_expiry(account, request)
    now = request.app.state.now()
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
    account: Annotated[Account, Depends(authenticated_member)],
    session: Annotated[LoginSession, Depends(current_session)],
    db: Db,
):
    return profile(account, session_csrf(request, response, session, db), db)


@router.post("/auth/logout", status_code=204)
def logout(
    request: Request,
    response: Response,
    session: Annotated[LoginSession, Depends(current_session)],
    db: Db,
):
    db.execute(
        update(LoginSession)
        .where(LoginSession.token_hash == session.token_hash)
        .values(revoked_at=request.app.state.now())
    )
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)


@router.get("/office/home")
def home(account: Annotated[Account, Depends(office_member)]):
    return {"active_run": None, "history": []}


class PersonalPassword(BaseModel):
    password: str = Field(min_length=12, max_length=1024, repr=False)


@router.post("/auth/setup-password", status_code=204)
def setup_password(
    values: PersonalPassword,
    request: Request,
    response: Response,
    member: Annotated[Account, Depends(authenticated_member)],
    session: Annotated[LoginSession, Depends(current_session)],
    db: Db,
):
    # Serialize replacement with login and other setup attempts for this account.
    account = db.scalar(
        select(Account)
        .where(Account.id == member.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not account:
        raise SignInRequired
    db.refresh(session)
    if session.revoked_at or account.temporary_password_expires_at is None:
        raise SignInRequired
    check_temporary_expiry(account, request)
    try:
        passwords.verify(account.password_hash, values.password)
    except VerificationError:
        pass
    else:
        raise TemporaryPasswordReused
    account.password_hash = passwords.hash(values.password)
    account.temporary_password_expires_at = None
    db.execute(
        update(LoginSession)
        .where(LoginSession.account_id == account.id)
        .values(revoked_at=request.app.state.now())
    )
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)


class DisplayName(BaseModel):
    display_name: DisplayNameValue


@router.post("/account/profile")
def edit_profile(
    values: DisplayName,
    account: Annotated[Account, Depends(locked_office_member)],
    db: Db,
):
    account.display_name = values.display_name
    return account_profile(account, db)


class PasswordChange(PersonalPassword):
    current_password: str = Field(min_length=1, max_length=1024, repr=False)


@router.post("/account/password", status_code=204)
def change_password(
    values: PasswordChange,
    request: Request,
    response: Response,
    account: Annotated[Account, Depends(locked_office_member)],
    session: Annotated[LoginSession, Depends(current_session)],
    db: Db,
):
    from office.accounts.credentials import lock_account, revoke_sessions

    account = lock_account(db, account.id)
    db.refresh(session)
    if session.revoked_at:
        raise SignInRequired
    try:
        passwords.verify(account.password_hash, values.current_password)
    except VerificationError:
        raise CurrentPasswordIncorrect from None
    if values.password == values.current_password:
        raise PasswordUnchanged
    account.password_hash = passwords.hash(values.password)
    revoke_sessions(db, account.id, request.app.state.now())
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)
