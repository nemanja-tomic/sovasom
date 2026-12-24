"""Record which runs use one-tap request cards."""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"


def upgrade():
    # Every run that exists at rollout, active or historical, keeps the legacy workflow.
    op.add_column(
        "runs",
        sa.Column("request_cards", sa.Boolean(), nullable=False, server_default=sa.false()),
    )


def downgrade():
    op.drop_column("runs", "request_cards")
