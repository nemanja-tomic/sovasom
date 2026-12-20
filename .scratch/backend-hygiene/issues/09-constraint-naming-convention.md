# 09: Postgres-compatible constraint naming convention

Status: ready-for-agent
Blocked by: 08

Parent: [Backend hygiene](../spec.md)
Spec stories: 16

**What to build:** A naming convention on `Base.metadata` that reproduces Postgres's default names, explicit names for every CHECK constraint, a migration that renames the existing CHECK constraints, a test that the names match, and ADR 0001.

## Acceptance criteria

- [ ] `Base.metadata` has a naming convention matching Postgres defaults for primary keys (`%(table_name)s_pkey`), foreign keys (`…_fkey`), unique constraints (`…_key`) and indexes. Before relying on it, the ticket verifies against a migrated database that every existing primary-key, foreign-key, unique and index name matches the convention.
- [ ] Every CHECK constraint (14 at grilling time) has an explicit, meaningful name in its model, such as `request_lines_quantity_positive`.
- [ ] One new migration renames each existing CHECK constraint from its current Postgres-generated name, read from a migrated database, to its new name, with a downgrade that restores the old names.
- [ ] A test compares constraint names in a migrated database (`pg_constraint` and indexes) with those the metadata declares, and fails on any mismatch.
- [ ] The drift test from 08 still passes.
- [ ] `docs/adr/` is created with `0001-postgres-compatible-constraint-names.md` (context, options, decision, consequences). The rejected option, conventional `pk_`/`fk_`/`uq_`/`ck_` names, would have renamed every key in every table.
- [ ] `docs/reference/backend/database.md` gains the naming convention section, linking the ADR.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
