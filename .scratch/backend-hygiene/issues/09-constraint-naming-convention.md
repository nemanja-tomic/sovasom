# 09: Postgres-compatible constraint naming convention

Status: done
Blocked by: 08

Parent: [Backend hygiene](../spec.md)
Spec stories: 16

**What to build:** A naming convention on `Base.metadata` that reproduces Postgres's default names, explicit names for every CHECK constraint, a migration that renames the existing CHECK constraints, a test that the names match, and ADR 0001.

## Acceptance criteria

- [x] `Base.metadata` has a naming convention matching Postgres defaults for primary keys (`%(table_name)s_pkey`), foreign keys (`…_fkey`), unique constraints (`…_key`) and indexes. Before relying on it, the ticket verifies against a migrated database that every existing primary-key, foreign-key, unique and index name matches the convention.
- [x] Every CHECK constraint (14 at grilling time) has an explicit, meaningful name in its model, such as `request_lines_quantity_positive`.
- [x] One new migration renames each existing CHECK constraint from its current Postgres-generated name, read from a migrated database, to its new name, with a downgrade that restores the old names.
- [x] A test compares constraint names in a migrated database (`pg_constraint` and indexes) with those the metadata declares, and fails on any mismatch.
- [x] The drift test from 08 still passes.
- [x] `docs/adr/` is created with `0001-postgres-compatible-constraint-names.md` (context, options, decision, consequences). The rejected option, conventional `pk_`/`fk_`/`uq_`/`ck_` names, would have renamed every key in every table.
- [x] `docs/reference/backend/database.md` gains the naming convention section, linking the ADR.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-24: Implemented, uncommitted for review.
  - Verified against a database migrated to `0014` on `postgres:19.0`: every primary-key, foreign-key and unique name already followed PostgreSQL's defaults, and every index followed SQLAlchemy's `ix_%(column_0_label)s`. The new name test, run red before any CHECK was named, listed only the 14 CHECK constraints.
  - `office/database.py`: `NAMING_CONVENTION` on `Base.metadata` (`pk`, `fk`, `uq`, `ix`; no `ck`, so CHECKs need explicit names). Alembic applies it to the operations of the existing migrations too; fresh databases still get the same names.
  - 14 CHECK constraints named in the models, such as `request_lines_quantity_positive`, `menu_items_kind_matches_shop` (was `menu_items_check`) and `menu_items_prices_match_kind` (was `menu_items_check1`). One was already named in the database, `ck_request_lines_unavailable_quantity` from `0009`, though unnamed in its model; it becomes `request_lines_unavailable_quantity_in_range`. The four names that existed before (`favourite_slot`, `unique_favourite_slot`, `uq_delivery_category`, `uq_runs_single_active`) are unchanged.
  - `migrations/versions/0015_check_constraint_names.py` renames them with `ALTER TABLE … RENAME CONSTRAINT`; its downgrade restores the old names. Checked by hand: upgrade, downgrade to `0014` (names identical to before), and `downgrade base` then `upgrade head`.
  - `test_migrated_constraint_names_match_models` in `test_schema_drift.py` compares primary-key, foreign-key, unique, CHECK and index names (via the SQLAlchemy inspector over `pg_constraint` and `pg_index`) with `Base.metadata`. Both tests now share a `migrated_engine` fixture. Shown failing on a model-only rename and on an unnamed CHECK (not committed).
  - `docs/adr/0001-postgres-compatible-constraint-names.md` created. `database.md` gained the naming convention section and the name test. The example constraint in `logging.md` is now `runs_status_known`.
  - Code review (standards and spec): applied the index wording in `database.py` and `database.md`, `database.md` Decisions entries for the convention and the name test, clearer prose, a `SchemaName` named tuple and one inspector in the test, and `runs_duration_minutes_in_range` for consistency.
  - ty, `ruff check`, `ruff format --check` and the full backend suite (421) pass. The Sonar `scan` waits for the commit, so the status stays `ready-for-agent`.
- 2026-12-24: Sonar `scan` passed on `backend-hygiene` at f08b7e7 (quality gate OK).
