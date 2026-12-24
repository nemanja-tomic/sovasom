"""Keep office favourites independent of shop ordering."""

import sqlalchemy as sa
from alembic import op

revision = "0013"
down_revision = "0012"


def upgrade():
    op.add_column("menu_items", sa.Column("favourite_position", sa.Integer()))
    op.create_check_constraint("favourite_slot", "menu_items", "favourite_position BETWEEN 0 AND 5")
    op.create_unique_constraint(
        "unique_favourite_slot",
        "menu_items",
        ["favourite_position"],
        deferrable=True,
        initially="DEFERRED",
    )


def downgrade():
    op.drop_column("menu_items", "favourite_position")
