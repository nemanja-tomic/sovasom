"""Turns application errors into HTTP responses."""

from collections.abc import Iterable, Mapping
from enum import StrEnum
from typing import Any

from fastapi.responses import JSONResponse

from office.errors import (
    Conflict,
    DomainError,
    Forbidden,
    Invalid,
    NotFound,
    Unauthenticated,
    Unavailable,
)

CATEGORY_STATUS: dict[type[DomainError], int] = {
    Unauthenticated: 401,
    Forbidden: 403,
    NotFound: 404,
    Conflict: 409,
    Invalid: 422,
    Unavailable: 503,
}


class WebErrorCode(StrEnum):
    """Codes for failures that no domain error describes."""

    INVALID_INPUT = "invalid_input"
    SERVER_ERROR = "server_error"


def error_response(status: int, detail: str, code: str, **details: Any) -> JSONResponse:
    return JSONResponse({"detail": detail, "code": code, **details}, status_code=status)


def domain_error_response(error: DomainError) -> JSONResponse:
    status = next(
        status for category, status in CATEGORY_STATUS.items() if isinstance(error, category)
    )
    return error_response(status, error.message, error.code)


def invalid_input_response(errors: Iterable[Mapping[str, Any]]) -> JSONResponse:
    """Answer Pydantic's errors without the values that caused them."""
    written = []
    fields = []
    for error in errors:
        message = error["msg"]
        # Only a ValueError raised by one of our validators carries a message written for people.
        if isinstance(raised := error.get("ctx", {}).get("error"), ValueError):
            message = str(raised)
            written.append(message)
        elif error["type"] == "uuid_parsing":
            # Pydantic's full sentence quotes the character that it could not read.
            message = "Input should be a valid UUID"
        location = error["loc"][1:] if error["loc"][:1] in {("body",), ("query",)} else error["loc"]
        fields.append({"field": ".".join(map(str, location)), "message": message})
    detail = " ".join(dict.fromkeys(written)) or "Check the supplied values."
    return error_response(422, detail, WebErrorCode.INVALID_INPUT, fields=fields)
