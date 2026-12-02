"""Logical closing reminders and category-specific device delivery."""

import sqlalchemy as sa
from alembic import op

revision = "0010"
down_revision = "0009"


def upgrade():
    op.add_column(
        "runs",
        sa.Column("reminders_enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.execute("UPDATE runs SET reminders_enabled = true WHERE duration_minutes > 2")
    op.add_column(
        "push_deliveries",
        sa.Column("category", sa.String(32), nullable=False, server_default="new_runs"),
    )
    op.drop_constraint(
        "push_deliveries_run_id_subscription_id_key", "push_deliveries", type_="unique"
    )
    op.create_unique_constraint(
        "uq_delivery_category", "push_deliveries", ["run_id", "subscription_id", "category"]
    )
    op.create_table(
        "closing_reminders",
        sa.Column("run_id", sa.Uuid(), sa.ForeignKey("runs.id"), primary_key=True),
        sa.Column("account_id", sa.Uuid(), sa.ForeignKey("accounts.id"), primary_key=True),
        sa.Column("enqueued_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade():
    op.drop_column("runs", "reminders_enabled")
    op.drop_table("closing_reminders")
    op.execute("DELETE FROM push_deliveries WHERE category = 'closing_reminders'")
    op.drop_constraint("uq_delivery_category", "push_deliveries", type_="unique")
    op.create_unique_constraint(
        "push_deliveries_run_id_subscription_id_key",
        "push_deliveries",
        ["run_id", "subscription_id"],
    )
    op.drop_column("push_deliveries", "category")
