"""Version submitted requests for concurrent edits and withdrawals."""

import sqlalchemy as sa
from alembic import op

revision = "0006"
down_revision = "0005"


def upgrade():
    op.add_column(
        "requests", sa.Column("revision", sa.Integer(), server_default="1", nullable=False)
    )


def downgrade():
    op.drop_column("requests", "revision")
