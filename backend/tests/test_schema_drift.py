"""The models and the migrations describe the same schema, so neither drifts unnoticed."""

import re
import subprocess
import sys
from pathlib import Path
from pprint import pformat
from typing import NamedTuple

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.migration import MigrationContext
from sqlalchemy import (
    CheckConstraint,
    Constraint,
    ForeignKeyConstraint,
    Index,
    Inspector,
    PrimaryKeyConstraint,
    Table,
    UniqueConstraint,
    inspect,
)

from office.accounts.models import Role
from office.database import Base, register_models
from office.runs.models import RunStatus
from office.runtime import build_engine

ALEMBIC_INI = Path(__file__).resolve().parents[2] / "alembic.ini"


@pytest.fixture
def migrated_engine(database_url):
    migrations = Config(ALEMBIC_INI)
    migrations.attributes["database_url"] = database_url
    command.upgrade(migrations, "head")
    register_models()
    engine = build_engine(database_url)
    yield engine
    engine.dispose()


def test_migrated_schema_matches_models(migrated_engine):
    with migrated_engine.connect() as connection:
        context = MigrationContext.configure(
            connection, opts={"compare_type": True, "compare_server_default": True}
        )
        differences = compare_metadata(context, Base.metadata)

    assert differences == [], "Models and migrations differ:\n" + pformat(differences)


class SchemaName(NamedTuple):
    table: str
    kind: str
    name: str | None


CONSTRAINT_KINDS: dict[type[Constraint], str] = {
    PrimaryKeyConstraint: "primary key",
    ForeignKeyConstraint: "foreign key",
    UniqueConstraint: "unique",
    CheckConstraint: "check",
}


def name_of(item: Constraint | Index) -> str | None:
    # SQLAlchemy types an unset name as a sentinel as well as None.
    return item.name if isinstance(item.name, str) else None


def declared_names(table: Table) -> set[SchemaName]:
    names = {
        SchemaName(table.name, CONSTRAINT_KINDS[type(item)], name_of(item))
        for item in table.constraints
    }
    names |= {SchemaName(table.name, "index", name_of(index)) for index in table.indexes}
    return names


def migrated_names(inspector: Inspector, table: str) -> set[SchemaName]:
    names = {SchemaName(table, "primary key", inspector.get_pk_constraint(table)["name"])}
    names |= {
        SchemaName(table, "foreign key", key["name"]) for key in inspector.get_foreign_keys(table)
    }
    names |= {
        SchemaName(table, "unique", key["name"]) for key in inspector.get_unique_constraints(table)
    }
    names |= {
        SchemaName(table, "check", check["name"])
        for check in inspector.get_check_constraints(table)
    }
    names |= {
        SchemaName(table, "index", index["name"])
        for index in inspector.get_indexes(table)
        if "duplicates_constraint" not in index
    }
    return names


def test_migrated_constraint_names_match_models(migrated_engine):
    # Alembic's comparison ignores most constraint names, so they are compared here.
    inspector = inspect(migrated_engine)
    declared: set[SchemaName] = set()
    migrated: set[SchemaName] = set()
    for table in Base.metadata.tables.values():
        declared |= declared_names(table)
        migrated |= migrated_names(inspector, table.name)

    mismatches = {
        "models only": sorted(declared - migrated, key=str),
        "migrated database only": sorted(migrated - declared, key=str),
    }
    assert declared == migrated, "Constraint names differ:\n" + pformat(mismatches)


@pytest.mark.parametrize(
    ("table", "rule_name", "values"),
    [("runs", "runs_status_known", RunStatus), ("grants", "grants_role_known", Role)],
)
def test_enum_values_match_the_database_rule(migrated_engine, table, rule_name, values):
    checks = inspect(migrated_engine).get_check_constraints(table)
    rule = next(check["sqltext"] for check in checks if check["name"] == rule_name)

    assert set(re.findall(r"'(\w+)'", rule)) == set(values)


# A fresh interpreter, because this test process has already imported every model.
UNREGISTERED_TABLES = """
import importlib
from importlib.metadata import entry_points

from office.database import Base, register_models

register_models()
registered = set(Base.metadata.tables)
importlib.import_module("office.app")
for script in entry_points(group="console_scripts"):
    if script.name.startswith("office-"):
        importlib.import_module(script.module)
print(*sorted(set(Base.metadata.tables) - registered))
"""


def test_register_models_covers_every_table_the_processes_load():
    result = subprocess.run(
        [sys.executable, "-c", UNREGISTERED_TABLES], capture_output=True, text=True
    )
    assert result.returncode == 0, result.stderr
    assert result.stdout.split() == []
