"""What a route can ask for.

For the access checks, see docs/reference/backend/access.md. For the database session, see
docs/reference/backend/database.md.
"""

import secrets
from collections.abc import Generator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from office.accounts.access import (
    Member,
    require_member,
    require_office_access,
    require_session,
    take_office_lock,
)
from office.accounts.cookies import CSRF_COOKIE, SESSION_COOKIE, digest
from office.accounts.errors import AdministratorRequired, CsrfRejected
from office.accounts.models import LoginSession, Role
from office.clock import ClockFunction
from office.config import Settings
from office.menus.errors import MenuMaintainerRequired


def database(request: Request) -> Generator[Session]:
    """Save everything the request changed when its route returns; undo it all on any error."""
    with request.app.state.sessions.begin() as db:
        yield db


# A request keeps its connection while it waits for a worker thread. Without a limit, a burst of
# requests can hold every connection while others hold every thread, and none can continue. Keep it
# below the pool's 15 connections: menu streams open their own sessions outside this limit.
MAX_REQUEST_SESSIONS = 10

# Function scope commits before the response is sent. With the default scope the client would get
# a success response even when the commit after it fails.
Db = Annotated[Session, Depends(database, scope="function", max_concurrency=MAX_REQUEST_SESSIONS)]


# These two only return what the app already holds, so they are async: a plain function would take a
# worker thread each time.
async def app_clock(request: Request) -> ClockFunction:
    return request.app.state.now


async def app_settings(request: Request) -> Settings:
    return request.app.state.settings


# The function, not the time: FastAPI could otherwise read the time before the request gets the
# office lock, and a deadline that passes during the wait would be missed.
Clock = Annotated[ClockFunction, Depends(app_clock)]
AppSettings = Annotated[Settings, Depends(app_settings)]


def current_session(request: Request, clock: Clock, db: Db) -> LoginSession:
    token_hash = digest(request.cookies.get(SESSION_COOKIE, ""))
    session = require_session(db, token_hash, clock())
    # The middleware compares the header with the cookie. This compares the cookie with the sign-in.
    if request.method not in {"GET", "HEAD", "OPTIONS"} and not secrets.compare_digest(
        session.csrf_hash, digest(request.cookies.get(CSRF_COOKIE, ""))
    ):
        raise CsrfRejected
    return session


CurrentSession = Annotated[LoginSession, Depends(current_session)]


def signed_in_member(session: CurrentSession, clock: Clock, db: Db) -> Member:
    return require_member(db, session.token_hash, clock())


def office_member(session: CurrentSession, clock: Clock, db: Db) -> Member:
    return require_office_access(db, session.token_hash, clock())


SignedInMember = Annotated[Member, Depends(signed_in_member)]
OfficeMember = Annotated[Member, Depends(office_member)]


def administrator(member: OfficeMember) -> Member:
    if Role.ADMINISTRATOR not in member.roles:
        raise AdministratorRequired
    return member


Administrator = Annotated[Member, Depends(administrator)]


def locked_member(member: OfficeMember, clock: Clock, db: Db) -> Member:
    """Check access again under the office lock, because it can end during the wait."""
    token_hash = member.session.token_hash
    take_office_lock(db)
    return require_office_access(db, token_hash, clock())


LockedMember = Annotated[Member, Depends(locked_member)]


def locked_administrator(member: LockedMember) -> Member:
    return administrator(member)


def locked_menu_maintainer(member: LockedMember) -> Member:
    if Role.MENU_MAINTAINER not in member.roles:
        raise MenuMaintainerRequired
    return member


LockedAdministrator = Annotated[Member, Depends(locked_administrator)]
LockedMenuMaintainer = Annotated[Member, Depends(locked_menu_maintainer)]
