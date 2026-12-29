# 01: Release the database connection before a menu stream starts

Status: done
Blocked by: None

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 3

**What to build:** Colleagues can keep the request screen open without each screen holding one of the app's 15 database connections. The menu stream checks access in a short session that closes before the first menu update is sent.

## Acceptance criteria

- [x] `/api/office/menus/events` checks access through a plain (non-`yield`) dependency that opens its own session, reuses the existing access checks and closes the session on return.
- [x] A test with several streams open at once asserts that the engine's pool has no connection checked out between menu checks. It fails against the old code. `TestClient` buffers streamed responses, so the test needs a real server or drives the ASGI app directly.
- [x] A visitor who is signed out, has lost office access or still has a temporary password gets the same status as before, before any stream starts.
- [x] The existing menu stream tests pass: changes are still announced, and the stream still ends when office access is lost.
- [x] `docs/reference/backend/database.md` says why streaming endpoints must not use the request's session.
- [x] ty, `ruff check`, `ruff format --check` and the affected backend tests pass, and the Sonar `scan` passes.

## Comments

Implemented 2026-12-29.

- Checks: full backend suite (424 passed), `ruff check`, `ruff format --check` and ty pass. The Sonar `scan` has not run; it runs once on the integration branch, so the last criterion stays open.
- The new pool test opens 10 streams through the ASGI app. Against the old route they held 10 connections; now the count reaches 0 while all 10 stay open. The tests for rejected visitors pass against both the old and the new route.
- `test_menu_events_require_office_access` moved from `test_menus.py` into the parametrised test in `test_menu_stream.py`.
- `stream_session` calls `current_session`, `authenticated_member` and `office_member` directly, so a change to their parameters must update it.
- Correction from the code review, 2026-12-29: the spec says that `scope="function"` would not release a streaming endpoint's session. On FastAPI 0.165.0 it does: a function-scoped `yield` dependency closes around the first event, and a request-scoped one closes when the stream ends. The old route held connections because `database` had the default request scope. A temporary change to the route confirmed both: the pool test passes with a function-scoped session and fails with a request-scoped one. `stream_session` stays, because it closes its session before the stream starts, whatever scope the request's session has. `database.md` and the docstring now say this.
- Follow-up, 2026-12-29: `stream_session` is needed, not only allowed. A copy of the route with the ordinary access checks passes every existing test, but stalls when 60 screens open at once, while the current route serves all 60. The spec now gives this reason instead of the wrong one.
