"""Dropping `run_close_jobs` can be undone, and leaves the runs as they were."""

from datetime import UTC, datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, text

from office.runtime import build_engine

ALEMBIC_INI = Path(__file__).resolve().parents[2] / "alembic.ini"

ACCEPTING_ID = "00000000-0000-4000-8000-000000000001"
ENDED_ID = "00000000-0000-4000-8000-000000000002"


def jobs(engine):
    with engine.connect() as connection:
        rows = connection.execute(
            text("SELECT id, run_id, due_at, completed_at FROM run_close_jobs ORDER BY run_id")
        ).all()
    assert len({row.id for row in rows}) == len(rows)
    return [(str(row.run_id), row.due_at, row.completed_at) for row in rows]


def columns(engine):
    return [
        (column["name"], str(column["type"]), column["nullable"])
        for column in inspect(engine).get_columns("run_close_jobs")
    ]


def runs(engine):
    with engine.connect() as connection:
        return connection.execute(text("SELECT * FROM runs ORDER BY id")).all()


def test_closing_jobs_are_dropped_and_a_downgrade_refills_them_from_the_runs(database_url):
    migrations = Config(ALEMBIC_INI)
    migrations.attributes["database_url"] = database_url
    engine = build_engine(database_url)
    try:
        command.upgrade(migrations, "0015")
        with engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO runs"
                    " (id, title, status, created_at, closes_at, duration_minutes, ended_at)"
                    " VALUES (:id, 'Unused', :status, :created_at, :closes_at, 15, :ended_at)"
                ),
                [
                    {
                        "id": ACCEPTING_ID,
                        "status": "accepting",
                        "created_at": datetime(2026, 11, 23, 10, 0, tzinfo=UTC),
                        "closes_at": datetime(2026, 11, 23, 10, 15, tzinfo=UTC),
                        "ended_at": None,
                    },
                    # Closed late, so its history shows the later moment.
                    {
                        "id": ENDED_ID,
                        "status": "cancelled",
                        "created_at": datetime(2026, 11, 20, 10, 0, tzinfo=UTC),
                        "closes_at": datetime(2026, 11, 20, 10, 15, tzinfo=UTC),
                        "ended_at": datetime(2026, 11, 20, 13, 0, tzinfo=UTC),
                    },
                ],
            )
        original_columns = columns(engine)
        original_runs = runs(engine)

        command.upgrade(migrations, "head")
        assert not inspect(engine).has_table("run_close_jobs")
        assert runs(engine) == original_runs

        command.downgrade(migrations, "0015")
        restored = inspect(engine)
        assert columns(engine) == original_columns
        assert [
            (key["name"], key["column_names"])
            for key in restored.get_unique_constraints("run_close_jobs")
        ] == [("run_close_jobs_run_id_key", ["run_id"])]
        assert "ix_run_close_jobs_due_at" in {
            index["name"] for index in restored.get_indexes("run_close_jobs")
        }
        ended_deadline = datetime(2026, 11, 20, 10, 15, tzinfo=UTC)
        assert jobs(engine) == [
            (ACCEPTING_ID, datetime(2026, 11, 23, 10, 15, tzinfo=UTC), None),
            (ENDED_ID, ended_deadline, ended_deadline),
        ]
        assert runs(engine) == original_runs

        command.upgrade(migrations, "head")
        assert not inspect(engine).has_table("run_close_jobs")
        assert runs(engine) == original_runs
    finally:
        engine.dispose()
