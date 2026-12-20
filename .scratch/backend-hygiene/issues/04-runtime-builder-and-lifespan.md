# 04: One runtime builder and a FastAPI lifespan

Status: ready-for-agent
Blocked by: 03

Parent: [Backend hygiene](../spec.md)
Spec stories: 6

**What to build:** One runtime builder that turns `Settings` into an engine and session factory for every process, a FastAPI lifespan that owns the app's engine, and engine disposal in every other process.

## Acceptance criteria

- [ ] One runtime builder module creates the engine (keeping `pool_pre_ping` and `hide_parameters`) and the session factory from `Settings`. The app, `office-worker`, `office-recording-worker`, `office-setup`, `office-recover-admin` and `migrations/env.py` use it. No other module calls `create_engine`. Alembic keeps its `NullPool` and its `database_url` override, through the builder.
- [ ] `create_app` passes a lifespan to `FastAPI` that creates the engine on startup and disposes it on shutdown. Request handling and `/api/health` reach the session factory as they do today.
- [ ] The workers and CLIs dispose their engine in a `finally` block, including on failure paths.
- [ ] Tests show the engine is disposed on app shutdown and on CLI exit, and the existing suite passes unchanged in behaviour.
- [ ] `docs/reference/backend/runtime.md` gains the runtime builder and lifespan, with the "why" for each: one place to build connections, clean shutdown, one tested boot path.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
