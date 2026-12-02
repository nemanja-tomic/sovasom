"""Distinct transactional lifecycle updates per device."""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"


def upgrade():
    op.add_column(
        "push_deliveries",
        sa.Column("event_key", sa.String(64), nullable=False, server_default="initial"),
    )
    op.add_column("push_deliveries", sa.Column("event_type", sa.String(32), nullable=True))
    op.drop_constraint("uq_delivery_category", "push_deliveries", type_="unique")
    op.create_unique_constraint(
        "uq_delivery_category",
        "push_deliveries",
        ["run_id", "subscription_id", "category", "event_key"],
    )


def downgrade():
    op.execute("DELETE FROM push_deliveries WHERE category = 'joined_updates'")
    op.drop_constraint("uq_delivery_category", "push_deliveries", type_="unique")
    op.create_unique_constraint(
        "uq_delivery_category", "push_deliveries", ["run_id", "subscription_id", "category"]
    )
    op.drop_column("push_deliveries", "event_type")
    op.drop_column("push_deliveries", "event_key")
