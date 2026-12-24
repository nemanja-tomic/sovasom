import importlib
from pathlib import Path

from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

OFFICE_DIR = Path(__file__).parent

# Keys get PostgreSQL's own default names and indexes SQLAlchemy's default, so every existing name
# stays. CHECK constraints have no entry: each model names its own. See docs/adr/0001.
NAMING_CONVENTION = {
    "pk": "%(table_name)s_pkey",
    "fk": "%(table_name)s_%(column_0_N_name)s_fkey",
    "uq": "%(table_name)s_%(column_0_N_name)s_key",
    "ix": "ix_%(column_0_label)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


def register_models() -> None:
    """Import every `office/<feature>/models.py`, so `Base.metadata` holds every table."""
    for path in sorted(OFFICE_DIR.glob("*/models.py")):
        importlib.import_module(f"office.{path.parent.name}.models")
