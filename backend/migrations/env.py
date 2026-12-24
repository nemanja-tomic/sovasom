from alembic import context
from sqlalchemy import pool

from office.config import Settings
from office.database import Base, register_models
from office.runtime import build_engine


def run_migrations():
    register_models()
    database_url = context.config.attributes.get("database_url") or Settings().database_url
    engine = build_engine(database_url, poolclass=pool.NullPool)
    try:
        with engine.connect() as connection:
            context.configure(connection=connection, target_metadata=Base.metadata)
            with context.begin_transaction():
                context.run_migrations()
    finally:
        engine.dispose()


run_migrations()
