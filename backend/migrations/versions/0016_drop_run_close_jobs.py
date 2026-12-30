"""Close runs from their own deadline instead of a separate closing job."""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"


def upgrade():
    op.drop_table("run_close_jobs")


def downgrade():
    op.create_table(
        "run_close_jobs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "run_id",
            sa.Uuid(),
            sa.ForeignKey("runs.id", ondelete="CASCADE"),
            unique=True,
            nullable=False,
        ),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_run_close_jobs_due_at", "run_close_jobs", ["due_at"])
    # Only a run that is accepting requests still has closing work. The rest closed at their
    # deadline, or earlier when they were cancelled before it. LEAST ignores a missing ended_at.
    op.execute(
        "INSERT INTO run_close_jobs (id, run_id, due_at, completed_at)"
        " SELECT gen_random_uuid(), id, closes_at,"
        " CASE WHEN status <> 'accepting' THEN LEAST(closes_at, ended_at) END"
        " FROM runs"
    )
