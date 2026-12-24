# 06: JSON logging with request IDs

Status: done
Blocked by: 04

Parent: [Backend hygiene](../spec.md)
Spec stories: 9, 10, 11

**What to build:** Stdlib logging that writes JSON lines to stdout in every process, a correlation ID per request, one access line per request, a logging 500 handler, and logged push failures, with no personal data in any log.

## Acceptance criteria

- [x] A `configure_logging()` sets up a JSON formatter on stdout, with no new dependency. Every entry point calls it once: the app (uvicorn's own loggers included), both workers and both CLIs. Each line has at least time, level, logger and event, plus the request ID inside a request.
- [x] Startup and shutdown are logged for the app and the workers.
- [x] Request-ID middleware accepts a well-formed incoming `X-Request-ID` (bounded length, safe characters), otherwise generates one, returns it in the `X-Request-ID` response header, and exposes it to log records through a context variable. CSRF rejections also carry the header.
- [x] One access line per request records method, route template (not the raw path, with a fixed marker for unmatched routes), status, duration in ms and request ID. Uvicorn's access log stays disabled.
- [x] A catch-all `Exception` handler returns a JSON 500 body and produces exactly one error record with traceback and request ID per unhandled exception.
- [x] Push transport failures, including exceptions currently swallowed as status 503, are logged with delivery ID, category and status or exception type. They are never logged with the endpoint URL or payload.
- [x] BLE001 sites marked for this ticket in 01 use `logger.exception` where that fits. CLIs that must not print secrets still print only their fixed messages.
- [x] Tests assert the JSON shape, request-ID propagation (incoming, generated, invalid incoming replaced), the access line, the 500 handler, and the absence of a known email, display name, password, session token, push endpoint and payload from records captured on failure paths.
- [x] `docs/reference/backend/logging.md` is created: format, what is and isn't logged, the privacy rule, request IDs, and the OpenTelemetry upgrade path. Its Decisions cover JSON over readable text and tests over a redaction filter.
- [x ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-23: Implemented, uncommitted, for review. Decisions agreed with the developer:
  - Unhandled exceptions are caught in `RequestLogMiddleware` (`office/request_log.py`), not in `exception_handler(Exception)`. Starlette re-raises after that handler so the server logs again, which gives two records or an untestable one. The middleware logs one record with the request ID and returns `{"detail": "Could not reach the office. Try again."}` (the frontend's existing fallback text) with `X-Request-ID`. `test_outbox_failure_rolls_back_announcement` now asserts a 500 instead of a raised `DBAPIError`.
  - Both workers turn SIGTERM into `SystemExit(0)`, so Docker stops log `worker stopped` and dispose the engine. `runtime.md` records it.
  - The route template is FastAPI's selected route (`scope["route"]`). Requests rejected before routing, including CSRF 403s, log `<unmatched>`: FastAPI 0.165 wraps included routers in a private class, so matching in the middleware would depend on internals.
  - Push failures log `delivery_id`, `category`, `attempt` and `status` or `error` (exception class name only; a transport error's text holds the endpoint). The BLE001 `noqa` stays with that reason. The CLI `noqa` sites keep their fixed messages; `logger.exception` does not fit there.
  - `office-setup` now also prints Alembic's migration lines as JSON on stdout; no caller parses its stdout. `office-recover-admin` logs nothing, so its stdout stays the JSON result.
  - Code review found that Postgres's `DETAIL` line in tracebacks quoted the failing row (run title, potentially emails, names or endpoints), and the privacy test missed it because `json.dumps` escaped non-ASCII. Agreed fix: the formatter writes every logged traceback with frames and exception classes but no messages, plus `sqlstate`, `constraint` and `table` for database errors. Log lines are now UTF-8 (`ensure_ascii=False`), and the privacy test compares decoded values. `logging.md` records it as a Decision.
  - Review cleanups: `running()` moved to `office/process.py` (logger `office.process`); `delivery.send` became `dispatch`, which computes the TTL itself; test helpers deduplicated (`json_lines`, `JsonLogs.events`, shared `unreachable` transport, `worker_environment` fixture).
  - ty, `ruff check`, `ruff format --check` and the full backend suite pass. Checked under real uvicorn: JSON startup/shutdown lines, access lines with templates, no uvicorn access lines. The Sonar `scan` refuses a dirty tree, so it waits for the commit and the status stays `ready-for-agent`.
- 2026-12-23: Sonar `scan` passed on `backend-hygiene` at b9e0ef0 (quality gate OK). Afterwards, comments that only restated code were removed (comment-only change, uncommitted). The `scan` passed again with that change (quality gate OK).
