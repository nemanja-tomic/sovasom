"""JSON log lines on stdout for every process, with the current request's ID.

Log only IDs and small enumerations. Never log emails, display names, passwords, tokens,
push endpoint URLs or notification payloads: see docs/reference/backend/logging.md.
"""

import json
import logging
import sys
import traceback
from contextvars import ContextVar
from datetime import UTC, datetime

import psycopg

# Set by the request-ID middleware for the duration of one request.
request_id: ContextVar[str | None] = ContextVar("request_id", default=None)

# Attributes every LogRecord has; anything else on a record came from `extra=`.
_RECORD_ATTRIBUTES = frozenset(vars(logging.makeLogRecord({}))) | {"message", "asctime"}
# uvicorn adds a terminal-colored copy of its message.
_IGNORED_EXTRAS = frozenset({"color_message"})

_HANDLER_NAME = "office-json"


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "event": record.getMessage(),
        }
        current = request_id.get()
        if current is not None:
            entry["request_id"] = current
        for key, value in vars(record).items():
            if key not in _RECORD_ATTRIBUTES and key not in _IGNORED_EXTRAS:
                entry[key] = value
        if record.exc_info and record.exc_info[1] is not None:
            error = record.exc_info[1]
            entry["exception"] = describe(error)
            entry.update(database_error(error))
        return json.dumps(entry, ensure_ascii=False, default=str)


_CAUSE = "\nThe above exception was the direct cause of the following exception:\n\n"
_CONTEXT = "\nDuring handling of the above exception, another exception occurred:\n\n"


def describe(error: BaseException, seen: set[int] | None = None) -> str:
    """A traceback with every frame and exception class in the chain, but no messages.

    A message can hold anything the failing code saw, such as Postgres's copy of a failing row.
    """
    seen = seen if seen is not None else set()
    seen.add(id(error))
    earlier = ""
    if error.__cause__ is not None and id(error.__cause__) not in seen:
        earlier = describe(error.__cause__, seen) + _CAUSE
    elif (
        error.__context__ is not None
        and not error.__suppress_context__
        and id(error.__context__) not in seen
    ):
        earlier = describe(error.__context__, seen) + _CONTEXT
    frames = "".join(traceback.format_tb(error.__traceback__))
    header = "Traceback (most recent call last):\n" if frames else ""
    kind = type(error)
    name = (
        kind.__qualname__
        if kind.__module__ == "builtins"
        else f"{kind.__module__}.{kind.__qualname__}"
    )
    return earlier + header + frames + name


def database_error(error: BaseException) -> dict[str, str]:
    """Postgres's error code, constraint and table for a database error in the chain.

    These name the schema object that failed, never the row.
    """
    current: BaseException | None = error
    seen: set[int] = set()
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        if isinstance(current, psycopg.Error) and current.sqlstate:
            fields = {
                "sqlstate": current.sqlstate,
                "constraint": current.diag.constraint_name,
                "table": current.diag.table_name,
            }
            return {key: value for key, value in fields.items() if value}
        current = current.__cause__ or current.__context__
    return {}


def configure_logging() -> None:
    """Send INFO and above from every logger, uvicorn's included, to stdout as JSON lines."""
    handler = logging.StreamHandler(sys.stdout)
    handler.set_name(_HANDLER_NAME)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers[:] = [item for item in root.handlers if item.name != _HANDLER_NAME]
    root.addHandler(handler)
    root.setLevel(logging.INFO)
    # uvicorn installs its own text handlers before it imports the app; route them through ours.
    server = logging.getLogger("uvicorn")
    server.handlers.clear()
    server.propagate = True
    # The request-ID middleware writes the access line. uvicorn logs access only while this
    # logger has a handler somewhere up its chain, so keep it detached from the root.
    access = logging.getLogger("uvicorn.access")
    access.handlers.clear()
    access.propagate = False
