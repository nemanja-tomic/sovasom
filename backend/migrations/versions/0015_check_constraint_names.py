"""Give every CHECK constraint the explicit name its model declares (docs/adr/0001)."""

from alembic import op

revision = "0015"
down_revision = "0014"

# (table, name PostgreSQL or an earlier migration gave it, name the model declares)
renames = (
    ("grants", "grants_role_check", "grants_role_known"),
    ("installation", "installation_id_check", "installation_single_row"),
    ("menu_items", "menu_items_shop_check", "menu_items_shop_known"),
    ("menu_items", "menu_items_check", "menu_items_kind_matches_shop"),
    ("menu_items", "menu_items_name_check", "menu_items_name_not_blank"),
    ("menu_items", "menu_items_position_check", "menu_items_position_not_negative"),
    ("menu_items", "menu_items_check1", "menu_items_prices_match_kind"),
    ("runs", "runs_status_check", "runs_status_known"),
    ("runs", "runs_title_check", "runs_title_not_blank"),
    ("runs", "runs_duration_minutes_check", "runs_duration_minutes_in_range"),
    ("request_lines", "request_lines_quantity_check", "request_lines_quantity_positive"),
    (
        "request_lines",
        "ck_request_lines_unavailable_quantity",
        "request_lines_unavailable_quantity_in_range",
    ),
    ("request_lines", "request_lines_unit_price_check", "request_lines_unit_price_not_negative"),
    ("request_lines", "request_lines_coffee_choice_check", "request_lines_coffee_choice_known"),
)


def rename(table, old, new):
    op.execute(f'ALTER TABLE "{table}" RENAME CONSTRAINT "{old}" TO "{new}"')


def upgrade():
    for table, old, new in renames:
        rename(table, old, new)


def downgrade():
    for table, old, new in renames:
        rename(table, new, old)
