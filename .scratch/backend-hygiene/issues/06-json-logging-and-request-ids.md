# 06: JSON logging with request IDs

Status: ready-for-agent
Blocked by: 04

Parent: [Backend hygiene](../spec.md)
Spec stories: 9, 10, 11

**What to build:** Stdlib logging that writes JSON lines to stdout in every process, a correlation ID per request, one access line per request, a logging 500 handler, and logged push failures, with no personal data in any log.

## Acceptance criteria

- [ ] A `configure_logging()` sets up a JSON formatter on stdout, with no new dependency. Every entry point calls it once: the app (uvicorn's own loggers included), both workers and both CLIs. Each line has at least time, level, logger and event, plus the request ID inside a request.
- [ ] Startup and shutdown are logged for the app and the workers.
- [ ] Request-ID middleware accepts a well-formed incoming `X-Request-ID` (bounded length, safe characters), otherwise generates one, returns it in the `X-Request-ID` response header, and exposes it to log records through a context variable. CSRF rejections also carry the header.
- [ ] One access line per request records method, route template (not the raw path, with a fixed marker for unmatched routes), status, duration in ms and request ID. Uvicorn's access log stays disabled.
- [ ] A catch-all `Exception` handler returns a JSON 500 body and produces exactly one error record with traceback and request ID per unhandled exception.
- [ ] Push transport failures, including exceptions currently swallowed as status 503, are logged with delivery ID, category and status or exception type. They are never logged with the endpoint URL or payload.
- [ ] BLE001 sites marked for this ticket in 01 use `logger.exception` where that fits. CLIs that must not print secrets still print only their fixed messages.
- [ ] Tests assert the JSON shape, request-ID propagation (incoming, generated, invalid incoming replaced), the access line, the 500 handler, and the absence of a known email, display name, password, session token, push endpoint and payload from records captured on failure paths.
- [ ] `docs/reference/backend/logging.md` is created: format, what is and isn't logged, the privacy rule, request IDs, and the OpenTelemetry upgrade path. Its Decisions cover JSON over readable text and tests over a redaction filter.
- [ ] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments
