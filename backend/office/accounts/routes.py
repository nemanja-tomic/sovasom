import hashlib
import secrets
from typing import Annotated

from argon2.exceptions import VerificationError
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from office import constants
from office.accounts.credentials import passwords
from office.accounts.models import Account, Installation, LoginSession, Membership
from office.accounts.profiles import account_profile

router = APIRouter(prefix="/api")
SESSION_COOKIE = "__Host-office_session"
CSRF_COOKIE = "__Host-office_csrf"
# Equal-cost verification for unknown email addresses; no usable account credential.
dummy_hash = passwords.hash(secrets.token_urlsafe(32))


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def database(request: Request):
    with request.app.state.sessions() as db:
        yield db


def current_session(request: Request, db: Annotated[Session, Depends(database)]) -> LoginSession:
    token = request.cookies.get(SESSION_COOKIE, "")
    session = db.get(LoginSession, digest(token)) if token else None
    if not session or session.revoked_at or session.expires_at <= request.app.state.now():
        raise HTTPException(401, "Please sign in again.")
    account = db.get(Account, session.account_id)
    if not account or not account.enabled:
        raise HTTPException(401, "Please sign in again.")
    if request.method not in {"GET", "HEAD", "OPTIONS"} and not secrets.compare_digest(
        session.csrf_hash, digest(request.cookies.get(CSRF_COOKIE, ""))
    ):
        raise HTTPException(403, "Refresh the page and try again.")
    return session


def check_temporary_expiry(account: Account, request: Request):
    if (
        account.temporary_password_expires_at is not None
        and account.temporary_password_expires_at <= request.app.state.now()
    ):
        raise HTTPException(
            403, "Temporary password expired. Ask an office administrator for help."
        )


def authenticated_member(
    request: Request,
    session: Annotated[LoginSession, Depends(current_session)],
    db: Annotated[Session, Depends(database)],
) -> Account:
    membership = db.get(Membership, session.account_id)
    account = db.get(Account, session.account_id, populate_existing=True)
    if not account or not account.enabled:
        raise HTTPException(401, "Please sign in again.")
    if not membership or not membership.active:
        raise HTTPException(403, "Your office access is no longer available.")
    check_temporary_expiry(account, request)
    return account


def office_member(
    account: Annotated[Account, Depends(authenticated_member)],
) -> Account:
    if account.temporary_password_expires_at is not None:
        raise HTTPException(403, "Choose a personal password before entering the office.")
    return account


def locked_office_member(
    request: Request,
    member: Annotated[Account, Depends(office_member)],
    db: Annotated[Session, Depends(database)],
    cookie_session: Annotated[LoginSession, Depends(current_session)],
):
    # Serialize permission-sensitive writes and recheck access after acquiring the lock.
    db.scalar(select(Installation).where(Installation.id == 1).with_for_update())
    session = db.get(LoginSession, cookie_session.token_hash, populate_existing=True)
    if not session or session.revoked_at or session.expires_at <= request.app.state.now():
        raise HTTPException(401, "Please sign in again.")
    account = db.get(Account, member.id, populate_existing=True)
    if not account or not account.enabled:
        raise HTTPException(401, "Please sign in again.")
    membership = db.get(Membership, account.id, populate_existing=True)
    if not membership or not membership.active or account.temporary_password_expires_at:
        raise HTTPException(403, "Office access unavailable.")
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
            raise HTTPException(401, "Please sign in again.")
        db.commit()
        remaining = int((session.expires_at - request.app.state.now()).total_seconds())
        cookie(response, CSRF_COOKIE, token, max(0, remaining))
    return token


@router.get("/auth/csrf")
def csrf(request: Request, response: Response, db: Annotated[Session, Depends(database)]):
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
    db: Annotated[Session, Depends(database)],
):
    account = db.scalar(
        select(Account)
        .where(Account.email == credentials.email.strip().casefold())
        .with_for_update()
    )
    try:
        passwords.verify(account.password_hash if account else dummy_hash, credentials.password)
    except VerificationError:
        raise HTTPException(401, "Email or password is incorrect.") from None
    if not account or not account.enabled:
        raise HTTPException(401, "Email or password is incorrect.")
    membership = db.get(Membership, account.id)
    if not membership or not membership.active:
        raise HTTPException(403, "Your office access is no longer available.")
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
    db.commit()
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
    db: Annotated[Session, Depends(database)],
):
    return profile(account, session_csrf(request, response, session, db), db)


@router.post("/auth/logout", status_code=204)
def logout(
    request: Request,
    response: Response,
    session: Annotated[LoginSession, Depends(current_session)],
    db: Annotated[Session, Depends(database)],
):
    db.execute(
        update(LoginSession)
        .where(LoginSession.token_hash == session.token_hash)
        .values(revoked_at=request.app.state.now())
    )
    db.commit()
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
    db: Annotated[Session, Depends(database)],
):
    # Serialize replacement with login and other setup attempts for this account.
    account = db.scalar(
        select(Account)
        .where(Account.id == member.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if not account:
        raise HTTPException(401, "Please sign in again.")
    db.refresh(session)
    if session.revoked_at or account.temporary_password_expires_at is None:
        raise HTTPException(401, "Please sign in again.")
    check_temporary_expiry(account, request)
    try:
        passwords.verify(account.password_hash, values.password)
    except VerificationError:
        pass
    else:
        raise HTTPException(
            422, "Choose a personal password different from the temporary password."
        )
    account.password_hash = passwords.hash(values.password)
    account.temporary_password_expires_at = None
    db.execute(
        update(LoginSession)
        .where(LoginSession.account_id == account.id)
        .values(revoked_at=request.app.state.now())
    )
    db.commit()
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)


class DisplayName(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)


@router.post("/account/profile")
def edit_profile(
    values: DisplayName,
    account: Annotated[Account, Depends(locked_office_member)],
    db: Annotated[Session, Depends(database)],
):
    name = values.display_name.strip()
    if not name:
        raise HTTPException(422, "Enter a display name.")
    account.display_name = name
    db.commit()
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
    db: Annotated[Session, Depends(database)],
):
    from office.accounts.credentials import lock_account, revoke_sessions

    account = lock_account(db, account.id)
    db.refresh(session)
    if session.revoked_at:
        raise HTTPException(401, "Please sign in again.")
    try:
        passwords.verify(account.password_hash, values.current_password)
    except VerificationError:
        raise HTTPException(401, "Current password is incorrect.") from None
    if values.password == values.current_password:
        raise HTTPException(422, "Choose a different new password.")
    account.password_hash = passwords.hash(values.password)
    revoke_sessions(db, account.id, request.app.state.now())
    db.commit()
    for name in [SESSION_COOKIE, CSRF_COOKIE]:
        cookie(response, name, "", 0)
