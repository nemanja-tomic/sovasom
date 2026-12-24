# Backend hygiene

Status: ready-for-agent
Blocked by: None

Effort map: [Backend architecture review follow-up](../backend-architecture/map.md)

## Problem Statement

The backend has no safety net for the refactors the architecture review recommends. It writes no logs, so failed pushes, worker crashes and 500s leave no trace. The worker loop dies on the first exception. Python has no type checker while the frontend does, and the Ruff rule set is narrow, with no format check. Models and hand-written migrations can drift unnoticed, and constraints carry names Postgres invented. The code imports only because four mechanisms add `backend/` to `sys.path`. Five entry points each build their own settings and engine and never dispose it. Policy values such as session and temporary-password lifetimes are literals scattered across files, and a test origin ships as the production default.

## Solution

Install `office` as a real package with one script per command and a single boot path. One runtime builder serves the app, the workers, the CLIs and Alembic, and a FastAPI lifespan owns the engine. Policy values move to one constants module and `public_origin` becomes required. Every process writes JSON log lines to stdout, with a correlation ID per request. The worker survives failing steps, backs off and reports health through a heartbeat file. Ruff gains FAST, RUF, DTZ, BLE and PT plus a format check, and ty checks all Python in pre-commit and CI. A test fails on any model/migration drift. A naming convention gives every constraint a deterministic name.

## User Stories

1. As a developer refactoring the backend, I want type errors caught before commit, so that moved code with broken call sites does not reach `main`.
2. As a developer, I want Ruff to flag FastAPI, naive-datetime and blind-except problems and to enforce formatting, so that reviews don't spend time on them.
3. As a developer, I want the backend importable without path workarounds, so that tests, Alembic, Docker and the CLIs find the code the same way.
4. As an operator, I want each command (worker, setup, administrator recovery, recording worker) to have a named script, so that I don't need to know module paths.
5. As an operator, I want one way the API boots, so that what tests exercise is what production runs.
6. As an operator, I want database connections closed cleanly on shutdown, so that restarts don't leave connections behind.
7. As an operator, I want the deployment to refuse to start without a real public origin, so that a test value never becomes production configuration.
8. As a developer, I want policy values such as session lifetime and the closing-reminder lead time defined once, so that changing one cannot leave a stale copy.
9. As an operator, I want failed pushes, worker step failures and unhandled errors logged, so that I can see what went wrong after the fact.
10. As an operator, I want logs free of personal data and push endpoint URLs, so that reading or sharing logs does not expose colleagues.
11. As an operator, I want each request's ID on its log lines and in the response header, so that I can connect a reported error to the server's logs.
12. As an operator, I want the worker to keep running through a database restart, so that closing and push delivery resume on their own.
13. As an operator, I want one failing worker step not to stop the other, so that a broken push doesn't stop runs from closing.
14. As an operator, I want a stuck worker to show as unhealthy and fail the deploy, so that a worker that can't work is noticed.
15. As a developer, I want a test that fails when models and migrations disagree, so that drift is caught in the commit that introduces it.
16. As a developer, I want every constraint to have a deterministic name, so that migrations and error handling can refer to it.

## Implementation Decisions

### Tooling

- Ruff selects FAST, RUF, DTZ, BLE and PT in addition to the current rules, and sets `src = ["backend"]` once the package exists. `accounts/routes.py` moves to `Annotated` dependencies and its B008 ignore is removed.
- Ruff `TRY` waits for typed domain errors (spec 2 on the map). Ruff `ANN` waits for module-by-module tightening.
- Deliberate broad `except Exception` blocks either log with `logger.exception` or carry a `noqa: BLE001` with a stated reason.
- `ruff format --check` runs in the pre-commit hook and CI. Any failure blocks the commit.
- ty, pinned in the dev dependency group at the latest stable release (1.5.0 when grilled; re-verify against official sources when the ticket starts), runs in the pre-commit hook and CI over `backend/office`, `backend/migrations`, `backend/tests` and `scripts`. It uses default rules, and every diagnostic is fixed with no baseline file.
- `AGENTS.md` (Commit checks) and `backend/AGENTS.md` (Development tools) are updated to require ty and the Ruff format check.

### Packaging and runtime

- `[tool.uv] package = true` with the `uv_build` backend, module `office` under `backend/`.
- `[project.scripts]`: `office-worker`, `office-setup`, `office-recover-admin`, `office-recording-worker`. Compose, `scripts/`, docs and tests call these scripts. The `python -m` entry blocks are removed, so each command has one invocation.
- These workarounds are removed: pytest `pythonpath`, Alembic `prepend_sys_path`, Docker `PYTHONPATH`, and the conftest subprocess `PYTHONPATH`.
- One boot path: `uvicorn office.main:app`. `office/main.py` stays as the entry point and calls `create_app()`; tests keep calling `create_app` with their own settings. `[tool.fastapi]` is deleted because the project does not install `fastapi-cli`, so nothing read it. The runtime image runs the virtual environment's executables directly instead of through `uv run`, and uv is mounted only while installing, so the runtime image does not ship it.
- One runtime builder module turns `Settings` into an engine and session factory. The app, both workers, both CLIs and `migrations/env.py` use it.
- The FastAPI lifespan creates the engine on startup and disposes it on shutdown. The workers and CLIs dispose it in a `finally` block. Tests already enter `TestClient` as a context manager, so the lifespan runs in tests.

### Configuration

- **Settings** hold only what differs between deployments. **Named constants in one policy module** hold product policy.
- Policy constants: temporary password lifetime (24 h, currently duplicated), session lifetime (30 days), closing-reminder lead time (2 minutes), maximum delivery attempts (5), push expiry (5 minutes), delivery retry delay (1 minute), delivery backoff base, and `OFFICE_TIMEZONE = "Europe/Belgrade"`.
- The office timezone is a constant, not a setting, because the frontend hard-codes the same zone. A backend-only setting would let backend run titles and UI times disagree. Promoting it is parked on the map.
- `public_origin` becomes required with no default. Tests and every invocation path supply it explicitly.

### Logging

- Stdlib `logging` writes JSON lines to stdout, configured once by a `configure_logging()` call in every entry point, including uvicorn's own loggers. No new dependency.
- Each line carries at least time, level, logger, event and, inside a request, the request ID. Extra fields are IDs and small enumerations.
- Logged: worker step failures with traceback; push transport failures with delivery ID, category and status; unhandled request exceptions; process startup and shutdown. No domain audit events such as "run announced".
- Privacy rule: never log emails, display names, passwords or tokens, push endpoint URLs or notification payloads. This is enforced by tests that exercise the failure paths and assert those values are absent. There is no regex redaction filter. Existing `hide_parameters` and `hide_input_in_errors` stay.
- Request-ID middleware assigns a correlation ID per request. It accepts a well-formed incoming `X-Request-ID`, otherwise generates one, returns it in the `X-Request-ID` response header and exposes it to log records through a context variable.
- One access line per request: method, route template (not the raw path), status, duration and request ID. Uvicorn's access log stays disabled.
- A catch-all `Exception` handler logs once with the request ID and returns a JSON 500 body.
- FastAPI's native OpenTelemetry is the upgrade path once a collector exists. It is out of scope here.

### Worker

- One guarded loop is shared by `office-worker` and `office-recording-worker`, which differ only in transport.
- Each step (closing due runs, delivering pending pushes) runs in its own guard. A failure logs its traceback and the other step still runs.
- After a failing tick the loop backs off exponentially from 1 s to a 30 s cap. One fully successful tick resets it to 1 s. `KeyboardInterrupt` and `SystemExit` propagate. The worker never exits because of repeated failures.
- After each tick in which every step succeeded, the worker touches a heartbeat file. The worker service in `compose.yaml` and `compose.release.yaml` gets a healthcheck that fails when the file is older than 30 s, so `docker compose up --wait` in deploy and verify-stack fails when the worker cannot work. A database row was rejected because the healthcheck must not depend on the database.

### Database

- A pytest test migrates an empty database to head and fails on any difference between the models and the schema, using Alembic's comparison. It runs in the existing backend suite. Drift found on first run is fixed in the same ticket.
- `Base.metadata` gets a naming convention that reproduces Postgres's default pattern (`%(table_name)s_pkey`, `…_fkey`, `…_key`), so existing primary-key, foreign-key and unique names already match. Every CHECK constraint (14 at grilling time) gets an explicit, meaningful name, and one migration renames the existing ones.
- Alembic does not compare constraint names, so a test compares the database's constraint names against the metadata.
- The conventional `pk_`/`fk_`/`uq_`/`ck_` template was rejected because it would rename every key in every table for cosmetic consistency. This is recorded as `docs/adr/0001-postgres-compatible-constraint-names.md`, creating `docs/adr/`.

### Documentation

- New `docs/reference/backend/` holds one file per topic. Each file describes **how it works** (kept current) and lists **Decisions**: each with its reason and the rejected alternative.
  - `tooling.md`: Ruff rule set, format check, ty, and why TRY and ANN wait.
  - `runtime.md`: package and scripts, single boot path, runtime builder, lifespan.
  - `logging.md`: format, what is logged, privacy rule, request ID, OpenTelemetry path.
  - `worker.md`: guarded loop, backoff, heartbeat and healthcheck.
  - `database.md`: naming convention (links ADR 0001), drift test.
- `docs/reference/configuration.md` gains the required `public_origin` and a pointer to the policy constants module.
- Existing docs that name `python -m office.*` commands are updated to the scripts.
- No glossary changes: nothing here changes business vocabulary.

## Testing Decisions

- Each ticket adds or updates unit and integration tests for the code it changes and runs the affected suites. The drift and constraint-name tests run against real Postgres in the existing backend suite.
- Logging tests capture records, assert the JSON shape, request-ID propagation and the access line, and assert the absence of personal data and push endpoint URLs on failure paths.
- Worker tests drive the loop with an injected sleep/clock and failing steps to cover isolation, backoff, reset and heartbeat behaviour, without real sleeping.
- No user-facing behaviour changes, so no Playwright workflow changes or browser verification are expected. Tickets that change images or compose (03, 07) build the runtime image and bring the stack up with `scripts/verify-stack.py` to confirm the services become healthy.
- Every ticket passes `ruff check`, plus `ruff format --check` and ty once those tickets land, and the Sonar `scan` before `Status: done`.

## Out of Scope

- Fixing the 422 handler and mapping `IntegrityError` by constraint name: spec 2 on the map.
- Moving repo-tooling tests out of `backend/tests`: parked on the map.
- Serving the office timezone to the frontend or making it a setting: parked on the map.
- Ruff `TRY` and `ANN`, annotation coverage, and native OpenTelemetry.
- Migration downgrade tests and a migration-head readiness check.
- Changes to `Caddyfile`, for example generating request IDs at the proxy.
