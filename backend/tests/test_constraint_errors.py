"""A broken database rule becomes a domain error only when the code that saves lists it by name."""

import ast

import pytest
from conftest import assert_rejected, headers_for, sign_in
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from office.database import OFFICE_DIR, Base, constraint_errors, register_models
from office.errors import Conflict
from office.runtime import build_engine


def break_every_save(sessions, table):
    """Add a rule that no code expects and that every new or changed row breaks."""
    with sessions.begin() as db:
        db.execute(text(f"ALTER TABLE {table} ADD CONSTRAINT unexpected CHECK (false) NOT VALID"))


@pytest.mark.parametrize(
    ("table", "path", "payload"),
    [
        pytest.param(
            "accounts",
            "/api/office/colleagues",
            {"email": "new@example.com", "display_name": "New colleague"},
            id="create-colleague",
        ),
        pytest.param(
            "accounts",
            "/api/office/colleagues/{actor}/reset-credentials",
            {"email": "changed@example.com"},
            id="reset-credentials",
        ),
        pytest.param("runs", "/api/office/runs", {"duration_minutes": 5}, id="announce-run"),
    ],
)
def test_an_unexpected_broken_rule_is_a_logged_server_error(
    office, json_logs, table, path, payload
):
    client, _, sessions = office
    actor = sign_in(client).json()["account"]["id"]
    break_every_save(sessions, table)

    response = client.post(path.format(actor=actor), headers=headers_for(client), json=payload)

    assert_rejected(response, 500, "server_error", "Could not reach the office. Try again.")
    (error,) = [line for line in json_logs.lines() if line["level"] == "ERROR"]
    assert error["event"] == "unhandled exception"
    assert error["constraint"] == "unexpected"
    assert "example.com" not in json_logs.text()


class CupTaken(Conflict):
    message = "That cup is taken."


@pytest.fixture
def cups(database_url):
    engine = build_engine(database_url)
    with Session(engine) as db:
        db.execute(
            text(
                "CREATE TABLE cups (name text NOT NULL CONSTRAINT cups_name_key UNIQUE,"
                " size integer CONSTRAINT cups_size_positive CHECK (size > 0))"
            )
        )
        db.execute(text("INSERT INTO cups VALUES ('blue', 1)"))
        yield db
    engine.dispose()


def test_a_listed_constraint_raises_its_domain_error(cups):
    with pytest.raises(CupTaken), constraint_errors({"cups_name_key": CupTaken}):
        cups.execute(text("INSERT INTO cups VALUES ('blue', 1)"))


@pytest.mark.parametrize(
    ("cup", "original"),
    [
        pytest.param({"name": "red", "size": 0}, "cups_size_positive", id="unlisted-constraint"),
        # PostgreSQL reports no constraint name when a NOT NULL column gets no value.
        pytest.param({"name": None, "size": 1}, "not-null constraint", id="unnamed-rule"),
    ],
)
def test_any_other_broken_rule_raises_the_original_error(cups, cup, original):
    with (
        pytest.raises(IntegrityError, match=original),
        constraint_errors({"cups_name_key": CupTaken}),
    ):
        cups.execute(text("INSERT INTO cups VALUES (:name, :size)"), cup)


def mapped_constraints():
    """The names in every `constraint_errors({...})` call in the application's code."""
    for path in sorted(OFFICE_DIR.rglob("*.py")):
        for node in ast.walk(ast.parse(path.read_text())):
            if (
                isinstance(node, ast.Call)
                and isinstance(node.func, ast.Name)
                and node.func.id == "constraint_errors"
            ):
                (mapping,) = node.args
                assert isinstance(mapping, ast.Dict), f"Write the mapping in the call: {path}"
                yield from (ast.literal_eval(name) for name in mapping.keys if name)


def test_mapped_constraints_exist_in_the_models():
    register_models()
    declared = {
        item.name
        for table in Base.metadata.tables.values()
        for item in (*table.constraints, *table.indexes)
    }
    mapped = set(mapped_constraints())
    assert {"accounts_email_key", "uq_runs_single_active"} <= mapped
    assert mapped <= declared
