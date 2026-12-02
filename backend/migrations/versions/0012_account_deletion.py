"""Erase accounts while retaining unattributed run and request history."""

from alembic import op

revision = "0012"
down_revision = "0011"

history_references = (("runs", "runner_id"), ("requests", "account_id"))
private_references = (
    ("grants", "account_id", "memberships", "account_id"),
    ("memberships", "account_id", "accounts", "id"),
    ("login_sessions", "account_id", "accounts", "id"),
    ("closing_reminders", "account_id", "accounts", "id"),
)


def replace_reference(table, column, target, target_column, ondelete=None):
    name = f"{table}_{column}_fkey"
    op.drop_constraint(name, table, type_="foreignkey")
    op.create_foreign_key(name, table, target, [column], [target_column], ondelete=ondelete)


def upgrade():
    for table, column in history_references:
        op.alter_column(table, column, nullable=True)
        replace_reference(table, column, "accounts", "id", "SET NULL")
    for reference in private_references:
        replace_reference(*reference, ondelete="CASCADE")


def downgrade():
    # PostgreSQL rejects this downgrade once anonymized history exists.
    for table, column in history_references:
        op.alter_column(table, column, nullable=False)
        replace_reference(table, column, "accounts", "id")
    for reference in private_references:
        replace_reference(*reference)
