"""Runtime-maintained menus with stable item references."""

import sqlalchemy as sa
from alembic import op

revision = "0003"
down_revision = "0002"


def upgrade():
    op.create_table(
        "menu_items",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("shop", sa.String(10), nullable=False),
        sa.Column("name", sa.String(100), nullable=False),
        sa.Column("kind", sa.String(10), nullable=False),
        sa.Column("price", sa.Numeric(10, 2)),
        sa.Column("blend_price", sa.Numeric(10, 2)),
        sa.Column("specialty_price", sa.Numeric(10, 2)),
        sa.Column("available", sa.Boolean(), nullable=False),
        sa.Column("retired", sa.Boolean(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.CheckConstraint("shop IN ('coffee', 'bakery')"),
        sa.CheckConstraint("kind IN ('coffee', 'other') AND (kind != 'coffee' OR shop = 'coffee')"),
        sa.CheckConstraint("length(trim(name)) > 0"),
        sa.CheckConstraint("position >= 0"),
        sa.CheckConstraint(
            "(kind = 'coffee' AND price IS NULL AND blend_price >= 0 "
            "AND specialty_price >= 0 AND blend_price IS NOT NULL "
            "AND specialty_price IS NOT NULL) OR "
            "(kind = 'other' AND price >= 0 AND price IS NOT NULL "
            "AND blend_price IS NULL AND specialty_price IS NULL)"
        ),
    )
    op.create_index("ix_menu_items_shop", "menu_items", ["shop"])


def downgrade():
    op.drop_table("menu_items")
