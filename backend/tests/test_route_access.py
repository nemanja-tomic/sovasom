"""Every route declares an access check. See docs/reference/backend/access.md."""

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.routing import iter_route_contexts

from office.app import create_app
from office.config import Settings
from office.dependencies import (
    CurrentSession,
    LockedAdministrator,
    LockedMember,
    OfficeMember,
    current_session,
    locked_member,
    office_member,
)
from office.menus.routes import stream_session

# Add a route here only when colleagues need it before they have office access.
NO_SIGN_IN = {
    ("GET", "/api/health"),
    ("GET", "/api/auth/csrf"),
    ("POST", "/api/auth/login"),
}
SIGN_IN_ONLY = {
    ("GET", "/api/auth/session"),
    ("POST", "/api/auth/logout"),
    ("POST", "/api/auth/setup-password"),
}
# The menu stream checks office access itself, so that it doesn't hold a database connection.
MENU_STREAM = {("GET", "/api/office/menus/events")}
# These change only the visitor's own sign-in or account, before they need office access. They don't
# take the office lock. Every other route that changes something does.
CHANGES_WITHOUT_OFFICE_LOCK = {
    ("POST", "/api/auth/login"),
    ("POST", "/api/auth/logout"),
    ("POST", "/api/auth/setup-password"),
}


def calls(dependant):
    """Every function that FastAPI calls for a route, including those behind other dependencies."""
    yield dependant.call
    for dependency in dependant.dependencies:
        yield from calls(dependency)


def routes_without(check, app):
    """Method and path of every route that doesn't call `check`, also in included routers."""
    missing = set()
    for route in iter_route_contexts(app.routes):
        dependant = getattr(route, "dependant", None)
        if dependant is None or check not in calls(dependant):
            # A mounted app has no methods, and nothing here can check it.
            missing |= {(method, route.path) for method in route.methods or {"*"}}
    return missing


def changes_without_office_lock(app):
    """Method and path of every route that may change something without the office lock.

    The method of a mounted app is unknown, so it counts as a change.
    """
    return {
        (method, path)
        for method, path in routes_without(locked_member, app)
        if method not in {"GET", "HEAD", "OPTIONS"}
    }


@pytest.fixture
def app():
    settings = Settings(
        _env_file=None,
        database_url="postgresql+psycopg://office:synthetic@localhost/unused",
        public_origin="https://testserver",
    )
    return create_app(settings)


def test_every_route_declares_an_access_check(app):
    assert routes_without(office_member, app) == NO_SIGN_IN | SIGN_IN_ONLY | MENU_STREAM
    assert routes_without(current_session, app) == NO_SIGN_IN | MENU_STREAM
    assert not MENU_STREAM & routes_without(stream_session, app)


def test_every_change_takes_the_office_lock(app):
    assert changes_without_office_lock(app) == CHANGES_WITHOUT_OFFICE_LOCK


def test_a_route_without_an_access_check_is_found():
    app, router, nested = FastAPI(openapi_url=None), APIRouter(), APIRouter()

    @app.get("/direct")
    @router.get("/included")
    @nested.get("/nested")
    def unprotected():
        pass

    @router.post("/signed-in")
    def signed_in(session: CurrentSession):
        pass

    @app.get("/direct-protected")
    @nested.post("/nested")
    def protected(actor: LockedMember):
        pass

    router.include_router(nested, prefix="/deep")
    app.include_router(router, prefix="/api")
    app.mount("/mounted", FastAPI())
    unchecked = {
        ("GET", "/direct"),
        ("GET", "/api/included"),
        ("GET", "/api/deep/nested"),
        ("*", "/mounted"),
    }
    assert routes_without(office_member, app) == unchecked | {("POST", "/api/signed-in")}
    assert routes_without(current_session, app) == unchecked


def test_a_change_without_the_office_lock_is_found():
    app, router = FastAPI(openapi_url=None), APIRouter()

    @app.get("/read")
    @app.put("/direct")
    @router.post("/included")
    @router.api_route("/both", methods=["GET", "DELETE"])
    def unlocked(actor: OfficeMember):
        pass

    @router.patch("/member")
    def locked(actor: LockedMember):
        pass

    @router.delete("/administrator")
    def locked_by_role(actor: LockedAdministrator):
        pass

    app.include_router(router, prefix="/api")
    app.mount("/mounted", FastAPI())
    assert changes_without_office_lock(app) == {
        ("PUT", "/direct"),
        ("POST", "/api/included"),
        ("DELETE", "/api/both"),
        ("*", "/mounted"),
    }
