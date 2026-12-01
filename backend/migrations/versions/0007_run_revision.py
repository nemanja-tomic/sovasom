"""Version run lifecycle actions."""

import sqlalchemy as sa
from alembic import op

revision = "0007"
down_revision = "0006"


def upgrade():
    op.add_column("runs", sa.Column("revision", sa.Integer(), server_default="1", nullable=False))


def downgrade():
    op.drop_column("runs", "revision")
