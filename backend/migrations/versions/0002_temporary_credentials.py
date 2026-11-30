"""Expiring setup-only credentials for administrator-created accounts."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"


def upgrade():
    op.add_column(
        "accounts", sa.Column("temporary_password_expires_at", sa.DateTime(timezone=True))
    )


def downgrade():
    op.drop_column("accounts", "temporary_password_expires_at")
