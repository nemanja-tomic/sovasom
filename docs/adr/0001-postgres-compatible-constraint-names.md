# PostgreSQL-compatible constraint names

## Context

Migrations and error handling need to refer to constraints by name, so every constraint needs a
deterministic one. Until migration `0015`, the models named almost none of them. PostgreSQL then
generated the names: `<table>_pkey`, `<table>_<columns>_fkey`, `<table>_<columns>_key` and
`<table>_<column>_check`, or `<table>_check`, `<table>_check1` and so on for a CHECK over several
columns. Two of those generated CHECK names, `menu_items_check` and `menu_items_check1`, say nothing
about the rule they enforce.

Alembic applies the naming convention of `Base.metadata` to the operations of every migration,
including the existing ones. Migrations `0010` and `0012` drop constraints by the names PostgreSQL
generated, such as `push_deliveries_run_id_subscription_id_key` and `runs_runner_id_fkey`.

## Considered options

- **A convention that reproduces PostgreSQL's names**, with an explicit name on every CHECK
  constraint. Every existing primary key, foreign key, unique constraint and index keeps its name,
  and one migration renames the 14 CHECK constraints.
- **The conventional `pk_%(table_name)s`, `fk_…`, `uq_…` and `ck_…` templates.** These names look
  consistent, but every key in every table would be renamed for no change in behaviour. Fresh
  databases would also give the constraints in the existing migrations the new names, so migrations
  `0010` and `0012` would no longer find the constraints they drop by name.
- **No convention**, naming every constraint by hand. Nothing would stop a new model from leaving a
  key unnamed, and the name would again come from PostgreSQL.

## Decision

`Base.metadata` uses a naming convention that produces the names PostgreSQL would generate:
`%(table_name)s_pkey`, `%(table_name)s_%(column_0_N_name)s_fkey` and
`%(table_name)s_%(column_0_N_name)s_key`. Indexes use `ix_%(column_0_label)s`, SQLAlchemy's default,
which every existing index already follows. The convention has no CHECK template. Each model gives
its CHECK constraints an explicit name that says what the rule enforces, such as
`request_lines_quantity_positive`.

## Consequences

- Existing installations keep every key and index name. Migration `0015` renames only the CHECK
  constraints, and its downgrade restores the old names.
- Fresh databases built from the existing migrations get the same names as production, because
  the convention matches what PostgreSQL generated.
- `test_migrated_constraint_names_match_models` fails on an unnamed CHECK constraint, and on any name
  that differs between the models and a migrated database.
- PostgreSQL truncates identifiers at 63 bytes, and SQLAlchemy shortens long convention names its
  own way. Keep every name under that limit. The name test fails if the two disagree.
- Names that already existed before the convention stay unchanged: `favourite_slot`,
  `unique_favourite_slot`, `uq_delivery_category` and `uq_runs_single_active`.
