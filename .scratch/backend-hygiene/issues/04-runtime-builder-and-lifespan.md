# 04: One runtime builder and a FastAPI lifespan

Status: done
Blocked by: 03

Parent: [Backend hygiene](../spec.md)
Spec stories: 6

**What to build:** One runtime builder that turns `Settings` into an engine and session factory for every process, a FastAPI lifespan that owns the app's engine, and engine disposal in every other process.

## Acceptance criteria

- [x] One runtime builder module creates the engine (keeping `pool_pre_ping` and `hide_parameters`) and the session factory from `Settings`. The app, `office-worker`, `office-recording-worker`, `office-setup`, `office-recover-admin` and `migrations/env.py` use it. No other module calls `create_engine`. Alembic keeps its `NullPool` and its `database_url` override, through the builder.
- [x] `create_app` passes a lifespan to `FastAPI` that creates the engine on startup and disposes it on shutdown. Request handling and `/api/health` reach the session factory as they do today.
- [x] The workers and CLIs dispose their engine in a `finally` block, including on failure paths.
- [x] Tests show the engine is disposed on app shutdown and on CLI exit, and the existing suite passes unchanged in behaviour.
- [x] `docs/reference/backend/runtime.md` gains the runtime builder and lifespan, with the "why" for each: one place to build connections, clean shutdown, one tested boot path.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-21: Implemented, uncommitted, for review. "No other module calls `create_engine`" is scoped to `backend/office` and `backend/migrations`, as the parent spec lists the processes that use the builder. `scripts/verify-backup.py` keeps its own one-off engine: it waits for a disposable restore database by raw URL with `connect_timeout`, not from `Settings`, and disposes it in a `finally`. Test fixtures also keep their admin engines. Agreed tests cover app shutdown, the failure paths of `office-setup` and `office-recover-admin`, and one interrupt per worker. A source-text guard test was declined. The Sonar `scan` refuses a dirty tree, so it waits for the commit and the status stays `ready-for-agent`.
- 2026-12-22: Sonar `scan` passed on `backend-hygiene` at 927248a (quality gate OK).
