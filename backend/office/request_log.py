"""Request IDs, one access line per request, and the catch-all for unhandled exceptions."""

import logging
import re
import time
import uuid

from starlette.datastructures import MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from office.error_responses import WebErrorCode, error_response
from office.logs import request_id

logger = logging.getLogger(__name__)

HEADER = "x-request-id"
UNMATCHED = "<unmatched>"
# Accept a caller's ID only if it is short and cannot break a log line or a header.
_WELL_FORMED = re.compile(r"[A-Za-z0-9._-]{1,128}")
# The frontend's own fallback text, so users see what they saw before this handler existed.
SERVER_ERROR = error_response(
    500, "Could not reach the office. Try again.", WebErrorCode.SERVER_ERROR
)
SERVER_ERROR.headers["Cache-Control"] = "no-store"


class RequestLogMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        incoming = dict(scope["headers"]).get(HEADER.encode(), b"").decode("latin-1")
        current = incoming if _WELL_FORMED.fullmatch(incoming) else uuid.uuid4().hex
        token = request_id.set(current)
        started = time.perf_counter()
        status = 500

        responded = False

        async def send_with_id(message: Message) -> None:
            nonlocal status, responded
            if message["type"] == "http.response.start":
                status, responded = message["status"], True
                MutableHeaders(scope=message).append(HEADER, current)
            await send(message)

        try:
            await self.app(scope, receive, send_with_id)
        except Exception:
            # The one record of this failure: not re-raised, so neither Starlette's
            # ServerErrorMiddleware nor uvicorn logs it again without the request ID.
            logger.exception("unhandled exception")
            if not responded:
                await SERVER_ERROR(scope, receive, send_with_id)
        finally:
            logger.info(
                "request",
                extra={
                    "method": scope["method"],
                    "route": self.route_template(scope),
                    "status": status,
                    "duration_ms": round((time.perf_counter() - started) * 1000, 1),
                },
            )
            request_id.reset(token)

    @staticmethod
    def route_template(scope: Scope) -> str:
        """The route FastAPI selected, as a path template; raw paths can hold IDs and personal data.

        Requests that never reach routing, such as CSRF rejections, get the unmatched marker.
        """
        return getattr(scope.get("route"), "path", UNMATCHED)
