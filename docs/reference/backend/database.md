# Backend database reference

Return to [development](../../development.md#checks-before-finishing). This page covers how the
models are registered, how constraints are named, the tests that fail when the models and the
migrations disagree, when a request's changes are saved, and why streaming endpoints open their own
sessions.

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

### Saving a request's changes

A request saves all of its changes or none of them. Every route and dependency that uses the
database takes `db: Db` from `office/dependencies.py`, and all of them share one session. That
session is one transaction, opened with `sessions.begin()`:

| The request                                     | The changes | The client gets                  |
| ----------------------------------------------- | ----------- | -------------------------------- |
| The route returns                               | Committed   | The route's response             |
| A route or dependency raises an error           | Undone      | The error's status and code      |
| The route returns, then the commit itself fails | Undone      | 500 with the code `server_error` |

`Db` declares its dependency with `scope="function"`, so the commit runs before the response is
sent. Use the alias instead of writing `Depends(database)`, so that the scope can't be forgotten.

Routes and the domain code they call never call `commit()` or `rollback()`. After a commit inside
its block, a `sessions.begin()` session refuses further work.

- Call `db.flush()` when the response needs a value that is generated on insert, such as a new menu
  item's ID. Call `db.refresh(row)` as well to read a row back as the database stored it.
- Call `db.flush()` inside the `constraint_errors` block that translates a
  [broken database rule](errors.md#broken-database-rules). Without it, the rule can break at the
  commit, after the route has returned.

`backend/tests/test_transactions.py` makes a commit fail and expects a 500, so it fails when
`scope="function"` is removed.

#### Closing due runs

`close_due_runs` closes the runs whose deadline has passed. The [runs reference](runs.md) covers what
closing does to a run. Reading a run closes overdue runs first, in the request's own transaction, so
a route doesn't call `close_due_runs`. It reads the run with `active_run`, `get_run` or
`require_open_run`, and the [runs reference](runs.md#reading-a-run) says when to use which. Run
history and reading one's own request don't close overdue runs.

`close_due_runs` takes the office lock only when a run is due, so other reads don't wait for changes.
[Closing at the deadline](runs.md#closing-at-the-deadline) describes the steps, and
[ADR 0002](../../adr/0002-one-office-lock.md) the reasons. A request that changes something already
holds the lock from its [access check](access.md#the-names-that-take-the-office-lock). A transaction
that takes the lock holds it until it ends, so nothing changes between closing due runs and acting on
one.

If the request then fails, the closing is undone with it. For example, a runner extends the deadline
of a run that has just fallen due. The request closes the run, rejects the change with a 409, and
undoes the closing. The deadline is still in `closes_at`, so the next read of the run or the worker,
about a second later, closes it again. No response shows the run as open in between.

#### Many requests at once

At most 10 requests hold a session at the same time (`MAX_REQUEST_SESSIONS` in
`office/dependencies.py`). The others wait before they take a worker thread or a connection, so they
don't block the requests that are already running.

Without the limit, a burst of about 55 requests stops the app. A request keeps its connection across
several steps, and each step needs one of the 40 worker threads. 15 requests hold every connection and
wait for a thread, while 40 others hold every thread and wait for a connection. Nothing moves until
the wait for a connection times out after 30 seconds.

Keep the limit below the 15 connections in the pool. Menu streams open their own short sessions
outside the limit, so some connections must stay free for them.
`backend/tests/test_simultaneous_requests.py` sends 60 requests at once, alone and with 60 menu
streams that open while the requests hold all the sessions they can. It fails without the limit, and
with a limit of 15.

#### Outside a request

The worker's `close due runs` step opens its own `sessions.begin()`. The `office-*` commands open
their own sessions too.

Push delivery in `office/notifications/delivery.py` uses several short transactions for each message,
because no transaction may stay open while it waits for the push service. The first one saves the
worker's claim on the delivery. Three steps follow:

1. A transaction takes the office lock, checks the message, saves what it decided and commits.
2. The message is sent, with no transaction and no database connection. Sending uses values copied
   in step 1, not database objects.
3. A new transaction takes the office lock and saves the result, if the delivery still exists, is not
   completed and has the same claim.

Someone who signs out just before step 2 may still get that message. See
[sending a message](../notifications.md#sending-a-message) for the details.

### Streaming endpoints

A streaming endpoint must not use the request's session, either directly or through an access check
that depends on it. When FastAPI closes the session depends on the scope of the session's own
dependency, and neither scope suits a stream:

| Scope of the session dependency | FastAPI 0.165.0 closes the session | Effect on the stream                                  |
| ------------------------------- | ---------------------------------- | ----------------------------------------------------- |
| `request`, FastAPI's default    | When the stream ends               | Each open screen holds a database connection          |
| `function`, which `Db` uses     | Around the first event             | The stream can't rely on the session for later events |

The app has 15 database connections (SQLAlchemy's default pool: 5, plus 10 overflow), so with
request scope about 15 open screens would block everyone else. Function scope on the access check
alone doesn't prevent that, because the session keeps its own scope.

Instead, check access in a plain dependency, one that returns rather than yields. It takes the
[`Clock`](tooling.md#use-annotated-for-fastapi-dependencies), opens its own session with
`request.app.state.sessions()`, calls `require_office_access` from the
[access rules](access.md#the-rules) and closes the session on return, before the first event is sent.
Return plain values from it, not database objects. A rejected visitor still gets the normal error
status, because the stream has not started. While streaming, open a short session for each database
read and close it before waiting.

`/api/office/menus/events` works this way. `stream_session` in `office/menus/routes.py` checks access
with `require_office_access` before the stream starts. Then `read_state` opens a session for each
menu check and calls `has_office_access` first. The stream ends when that returns `False`.
`backend/tests/test_menu_stream.py` opens several streams and fails if they keep connections checked
out between checks.

## Decisions

### Names that PostgreSQL would generate over `pk_`/`fk_`/`uq_`/`ck_` templates

**Reason:** Every existing key keeps its name, so only the CHECK constraints needed a migration, and
the existing migrations that drop constraints by their generated names still work on a fresh
database. [ADR 0001](../../adr/0001-postgres-compatible-constraint-names.md) records the decision.

**Rejected:** The conventional `pk_`, `fk_`, `uq_` and `ck_` templates, which would rename every
key in every table for no change in behaviour.

### Commit before the response

**Reason:** FastAPI cleans up a `yield` dependency after sending the response by default. With the
commit in that cleanup, a save that fails still gives the client a success response. With
`scope="function"` the commit runs first, so a failure becomes a 500. One dependency decides for
every route, so none can forget to save or save half of its work.

**Rejected:** The default scope, for the reason above. A commit in each route, as before, which each
new route has to remember.

### Limit how many requests hold a session

**Reason:** FastAPI's `max_concurrency` makes the extra requests wait without using a thread or a
connection. It is set once, on the shared `Db`, so it covers every route.

**Rejected:** A larger connection pool, which only moves the point where the app stops. A shorter
connection timeout, which turns the stop into errors. A limit of 15, the size of the pool: the app
still stops when menu streams open while requests hold every connection.

### Close due runs in the request's transaction

**Reason:** A request that changes something holds the office lock from before it closes due runs
until it is saved, so the exact deadline is respected. Undoing the closing when the request fails
loses nothing, because it is worked out again from `closes_at`.

**Rejected:** A separate transaction that closes due runs first. It releases the office lock between
closing due runs and acting on the run. A run can pass its closing deadline in that gap and still look
open, so its deadline could be extended or a request withdrawn.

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
