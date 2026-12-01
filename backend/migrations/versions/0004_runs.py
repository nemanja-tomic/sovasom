"""Single active run and durable closing work."""

import sqlalchemy as sa
from alembic import op

revision = "0004"
down_revision = "0003"


def upgrade():
    op.create_table(
        "runs",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("runner_id", sa.Uuid(), sa.ForeignKey("accounts.id"), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("closes_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("cancelled_reason", sa.Text()),
        sa.Column("ended_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("status IN ('accepting', 'shopping', 'collected', 'cancelled')"),
        sa.CheckConstraint("length(trim(title)) > 0"),
        sa.CheckConstraint("duration_minutes BETWEEN 1 AND 180"),
    )
    op.create_index("ix_runs_runner_id", "runs", ["runner_id"])
    op.create_index("ix_runs_status", "runs", ["status"])
    op.create_index("ix_runs_closes_at", "runs", ["closes_at"])
    op.create_index(
        "uq_runs_single_active",
        "runs",
        [sa.text("(1)")],
        unique=True,
        postgresql_where=sa.text("status IN ('accepting', 'shopping')"),
    )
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


def downgrade():
    op.drop_table("run_close_jobs")
    op.drop_table("runs")
