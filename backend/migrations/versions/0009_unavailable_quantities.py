"""Record run-specific unavailable quantities."""

import sqlalchemy as sa
from alembic import op

revision = "0009"
down_revision = "0008"


def upgrade():
    op.add_column(
        "request_lines",
        sa.Column("unavailable_quantity", sa.Integer(), server_default="0", nullable=False),
    )
    op.create_check_constraint(
        "ck_request_lines_unavailable_quantity",
        "request_lines",
        "unavailable_quantity >= 0 AND unavailable_quantity <= quantity",
    )


def downgrade():
    op.drop_constraint(
        "ck_request_lines_unavailable_quantity", "request_lines", type_="check"
    )
    op.drop_column("request_lines", "unavailable_quantity")
