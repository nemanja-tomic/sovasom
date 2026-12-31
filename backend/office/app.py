import logging
import secrets
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from sqlalchemy import text

from office.accounts.colleagues import membership_router
from office.accounts.colleagues import router as colleagues_router
from office.accounts.cookies import CSRF_COOKIE
from office.accounts.errors import CsrfRejected
from office.accounts.routes import router
from office.clock import ClockFunction
from office.config import Settings
from office.dependencies import Db
from office.error_responses import domain_error_response, invalid_input_response
from office.errors import DomainError
from office.menus.routes import router as menus_router
from office.notifications.routes import router as notifications_router
from office.request_log import RequestLogMiddleware
from office.requests import models as request_models  # noqa: F401
from office.requests.routes import router as requests_router
from office.runs import models as run_models  # noqa: F401
from office.runs.routes import router as runs_router
from office.runtime import open_sessions

logger = logging.getLogger(__name__)


def create_app(settings: Settings | None = None, clock: ClockFunction | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(server: FastAPI):
        if hasattr(server.state, "sessions"):
            # A nested TestClient on the same app shares the running engine; its owner disposes it.
            yield
            return
        with open_sessions(settings) as sessions:
            server.state.sessions = sessions
            logger.info("app started")
            try:
                yield
            finally:
                del server.state.sessions
                logger.info("app stopped")

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    app.state.settings = settings
    app.state.now = clock or (lambda: datetime.now(UTC))

    @app.middleware("http")
    async def protect_requests(request: Request, call_next):
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            token = request.headers.get("x-csrf-token", "")
            valid = (
                request.headers.get("origin") == settings.public_origin
                and bool(token)
                and secrets.compare_digest(token, request.cookies.get(CSRF_COOKIE, ""))
            )
            if not valid:
                return domain_error_response(CsrfRejected())
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        return response

    # Added after protect_requests, so it wraps it: CSRF rejections carry the request ID too.
    app.add_middleware(RequestLogMiddleware)

    @app.exception_handler(DomainError)
    async def domain_error(request, exc):
        return domain_error_response(exc)

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request, exc):
        return invalid_input_response(exc.errors())

    @app.get("/api/health")
    def health(db: Db):
        db.execute(text("SELECT 1"))
        return {"status": "ok"}

    app.include_router(router)
    app.include_router(notifications_router)
    app.include_router(colleagues_router)
    app.include_router(membership_router)
    app.include_router(menus_router)
    app.include_router(runs_router)
    app.include_router(requests_router)
    return app
