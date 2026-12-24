"""The one place that turns settings into database connections, for every process."""

from collections.abc import Generator
from contextlib import contextmanager

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import Pool

from office.config import Settings


def build_engine(database_url: str, poolclass: type[Pool] | None = None) -> Engine:
    """Create an engine that checks pooled connections and keeps bound values out of errors."""
    return create_engine(
        database_url, poolclass=poolclass, pool_pre_ping=True, hide_parameters=True
    )


@contextmanager
def open_sessions(settings: Settings) -> Generator[sessionmaker[Session]]:
    """Yield a session factory for the configured database; close every connection on exit."""
    engine = build_engine(settings.database_url)
    try:
        yield sessionmaker(engine, expire_on_commit=False)
    finally:
        engine.dispose()
