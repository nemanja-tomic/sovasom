"""The request's database session: see docs/reference/backend/database.md."""

from collections.abc import Generator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session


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
