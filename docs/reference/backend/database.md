# Backend database reference

Return to [development](../../development.md#checks-before-finishing). This page covers how the
models are registered, how constraints are named and the tests that fail when the models and the
migrations disagree.

## How it works

### Models and migrations

The SQLAlchemy models describe the schema the code expects. The hand-written Alembic migrations in
`backend/migrations/versions/` build the schema that every installation actually has. A change to
one needs a matching change to the other: a model change ships with a new migration.

### Registering the models

`Base.metadata` in `office/database.py` holds a table only once the module that defines its model
has been imported. `register_models()` imports every `office/<feature>/models.py`, found by path, so
a new feature's `models.py` is registered without editing a list. Finding the files by path also
covers feature directories without an `__init__.py`, such as `office/requests/`.

`backend/migrations/env.py` and the drift test both call `register_models()`, so autogenerate and
the test see the same tables. Define every model in its feature's `models.py`.

### Naming convention

`Base.metadata` has a naming convention that gives keys the names PostgreSQL generates and indexes
SQLAlchemy's default names, so every key and index created before the convention kept its name.
[ADR 0001](../../adr/0001-postgres-compatible-constraint-names.md) records why.

| Object            | Name                                         | Example                           |
| ----------------- | -------------------------------------------- | --------------------------------- |
| Primary key       | `<table>_pkey`                               | `runs_pkey`                       |
| Foreign key       | `<table>_<columns>_fkey`                     | `runs_runner_id_fkey`             |
| Unique constraint | `<table>_<columns>_key`                      | `requests_run_id_account_id_key`  |
| Index             | `ix_<table>_<column>`                        | `ix_runs_status`                  |
| CHECK constraint  | Explicit, `<table>_<what the rule enforces>` | `request_lines_quantity_positive` |

The convention has no CHECK template, so give every `CheckConstraint` a `name=` that says what it
enforces, and use the same name in its migration. Keep every name under PostgreSQL's 63-byte limit.
A unique constraint or index can also take an explicit `name=`, which the convention leaves as it
is.

Migrations run with the same convention, because Alembic applies the naming convention of
`target_metadata` to `op.create_table` and the other operations. A key or index that a migration
leaves unnamed gets the name the table above gives it. A CHECK constraint it leaves unnamed gets a
name from PostgreSQL, which the name test rejects.

### Schema tests

`backend/tests/test_schema_drift.py` runs in the backend suite, so CI and `scripts/sonar-check.py`
run it with every other backend test.

| Test                                                         | Fails when                                                                       |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `test_migrated_schema_matches_models`                        | The models and a database migrated to head differ                                |
| `test_migrated_constraint_names_match_models`                | A constraint or index name differs between the models and the migrated database  |
| `test_register_models_covers_every_table_the_processes_load` | The API or an `office-*` command loads a table that `register_models()` does not |

`test_migrated_schema_matches_models` creates an empty database, runs `alembic upgrade head` on it
and compares the result with `Base.metadata` through Alembic's `compare_metadata`, with type and
server-default comparison on. A failure lists every difference, in the same form autogenerate uses,
for example `('add_column', None, 'runs', Column('probe', ...))` for a model column with no
migration.

`test_migrated_constraint_names_match_models` migrates an empty database to head and reads the
names of its primary keys, foreign keys, unique constraints, CHECK constraints and indexes. It fails
with every name found only in the models or only in the database, such as an unnamed
`CheckConstraint` or a constraint renamed in a model without a migration.

`test_register_models_covers_every_table_the_processes_load` runs in a new interpreter, because the
test process has already imported every model. It calls `register_models()`, then imports
`office.app` and every `office-*` script's module, and fails with the names of any tables that
appear only after those imports.

To fix a failure, write the migration the model change needs, or correct the model when the
migration is right. Then run the test again:

```sh
uv run --frozen pytest backend/tests/test_schema_drift.py
```

The tests need `TEST_DATABASE_URL`; see the [testing reference](../testing.md#focused-backend-tests).

### What the comparison covers

| Compared                                    | Not compared                        |
| ------------------------------------------- | ----------------------------------- |
| Tables and columns                          | CHECK constraints, and their names  |
| Column types and nullability                | Primary-key changes, and their name |
| Server defaults                             | Foreign-key names                   |
| Foreign keys, by their columns and targets  |                                     |
| Indexes and unique constraints, by name too |                                     |

The name test covers the names the comparison skips. A CHECK constraint that is added or removed in
a model but not in a migration fails the name test. A changed CHECK expression under the same name
passes both tests, so review CHECK constraint changes by hand against the migration.

## Decisions

### Names that PostgreSQL would generate over `pk_`/`fk_`/`uq_`/`ck_` templates

**Reason:** Every existing key keeps its name, so only the CHECK constraints needed a migration, and
the existing migrations that drop constraints by their generated names still work on a fresh
database. [ADR 0001](../../adr/0001-postgres-compatible-constraint-names.md) records the decision.

**Rejected:** The conventional `pk_`, `fk_`, `uq_` and `ck_` templates, which would rename every
key in every table for no change in behaviour.

### A name test beside Alembic's comparison

**Reason:** Alembic does not compare CHECK constraints, primary-key names or foreign-key names, so
a constraint renamed or left unnamed in a model passes the drift test. Reading the names from the
migrated database covers them in the same suite.

**Rejected:** Relying on review to keep the names in the models and the migrations in step.

### A test in the backend suite over a separate CI step

**Reason:** The comparison needs a real PostgreSQL database, and the backend suite already
creates an empty one per test from `TEST_DATABASE_URL`, which the test migrates to head. As a test it runs in local runs, in CI and in the
Sonar `scan` with no new workflow step, and a failure names the differences next to the other test
results.

**Rejected:** An `alembic check` step in CI, which needs its own database service, settings and
migration run, and does not run when a developer runs the backend suite. Generating a migration with
autogenerate and failing when it is not empty, which has the same costs and leaves a file to clean
up.

### Find the models by path

**Reason:** One function registers the models for Alembic and for the test, and it finds new
`models.py` files without a hand-kept list. Searching the directories finds feature directories
whose `__init__.py` is missing, which `pkgutil.walk_packages` skips without an error.

**Rejected:** A list of imports in `env.py` and the test, where a forgotten entry hides a model from
both. Importing every module in the package, which runs `office.main` and builds an app that needs
deployment settings.
