# Backend logging reference

Return to [development](../../development.md#checks-before-finishing). This page covers what the
backend logs, the format, request IDs and the rule that keeps personal data out of logs.

## How it works

### Format

Every backend process writes one JSON object per line to stdout, so `docker compose logs` collects
it. Each line has at least these fields:

| Field        | Value                                                             |
| ------------ | ----------------------------------------------------------------- |
| `time`       | UTC time with milliseconds, ISO 8601                              |
| `level`      | `INFO`, `WARNING` or `ERROR`                                      |
| `logger`     | Logger name, such as `office.request_log` or `uvicorn.error`      |
| `event`      | What happened, such as `request` or `push failed`                 |
| `request_id` | The current request's ID; present only for lines inside a request |

Other fields come from the `extra=` argument of the logging call. They hold IDs and small
enumerations only. A line logged with an exception also has `exception`: its traceback without
messages; see [Exceptions](#exceptions). Text is UTF-8, so names such as `Čaj` stay readable.

```json
{
  "time": "2026-12-23T10:15:02.481+00:00",
  "level": "INFO",
  "logger": "office.request_log",
  "event": "request",
  "request_id": "8c4dae9f3e424bb582a74f56521290bf",
  "method": "GET",
  "route": "/api/office/runs/{run_id}",
  "status": 401,
  "duration_ms": 12.9
}
```

To follow one request, filter by its ID, for example
`docker compose logs backend | grep 8c4dae9f3e424bb582a74f56521290bf`.

### Configuration

`office/logs.py` holds the formatter and `configure_logging()`. Both use only the standard
library's `logging`. `configure_logging()` sends `INFO` and above from every logger to stdout. Each
entry point calls it once, before it does anything else:

| Entry point                                | Where                                                 |
| ------------------------------------------ | ----------------------------------------------------- |
| API                                        | `office/main.py`, before `create_app()`               |
| `office-worker`, `office-recording-worker` | First line of `main()`                                |
| `office-setup`, `office-recover-admin`     | First line of `main()`; they print fixed messages too |

uvicorn sets up its own text logging before it imports `office.main`. `configure_logging()` then
removes uvicorn's handlers, so uvicorn's startup and shutdown lines are JSON too.

uvicorn's access log stays off. `--no-access-log` disables it, and `configure_logging()` keeps the
`uvicorn.access` logger detached from the root. uvicorn writes access lines whenever that logger has
a handler, so attaching it would turn them back on. The request middleware writes the access line
instead.

Tests that run an entry point in-process call `configure_logging()` through it, and an autouse
fixture in `backend/tests/conftest.py` undoes that setup after each test. Other tests capture
records with the `json_logs` fixture, which formats them as the same JSON lines.

### What is logged

| Event                              | Logger                          | Level   | Fields                                                        |
| ---------------------------------- | ------------------------------- | ------- | ------------------------------------------------------------- |
| `app started`, `app stopped`       | `office.app`                    | INFO    | none                                                          |
| `worker started`, `worker stopped` | `office.process`                | INFO    | `worker`: the script name                                     |
| `worker step failed`               | `office.worker_loop`            | ERROR   | `step`, `exception`, and database codes for a database error  |
| `request`                          | `office.request_log`            | INFO    | `method`, `route`, `status`, `duration_ms`                    |
| `unhandled exception`              | `office.request_log`            | ERROR   | `exception`, and database codes for a database error          |
| `push failed`                      | `office.notifications.delivery` | WARNING | `delivery_id`, `category`, `attempt`, and `status` or `error` |
| uvicorn's own lines                | `uvicorn.error`                 | INFO    | none                                                          |

The backend does not log domain events, such as a run being announced. A worker step that raises
is logged and the worker keeps running; see the [worker reference](worker.md).

### Request IDs

`office/request_log.py` holds `RequestLogMiddleware`, a pure ASGI middleware. `create_app` adds it
after every other middleware, so it wraps them all, including the CSRF check. For each request it:

1. Takes the incoming `X-Request-ID` header if it is 1 to 128 characters of letters, digits, `.`,
   `_` and `-`. Otherwise it generates a random 32-character hex ID.
2. Stores the ID in the `request_id` context variable in `office/logs.py`. The formatter adds it to
   every line logged while the request runs, including lines from code in the thread pool.
3. Returns the ID in the `X-Request-ID` response header, on every response, including CSRF
   rejections and 500s.

A user who reports an error can read the ID from the browser's network panel. Searching the logs
for that ID finds every line of the request.

### Access line

After each request the middleware logs one `request` line with the method, the route template,
the status and the duration in milliseconds. The route template is the path of the route FastAPI
selected, such as `/api/office/runs/{run_id}`, never the raw path: raw paths can contain IDs and
email addresses. A request that never reached a route gets `<unmatched>`. That covers unknown paths
(404) and requests the CSRF check rejected before routing (403).

### Unhandled exceptions

When a request raises an exception that nothing else handles, the middleware does three things:

- It logs one `unhandled exception` line with the traceback and the request ID.
- It returns status 500 with
  `{"detail": "Could not reach the office. Try again.", "code": "server_error"}`, plus
  `X-Request-ID` and `Cache-Control: no-store`. The frontend already showed this text for a failed
  request. The [errors reference](errors.md) covers the body.
- It does not re-raise the exception, so Starlette and uvicorn do not log it a second time.

If the response had already started, the middleware only logs. Because the exception is not
re-raised, `TestClient` receives the 500 response instead of the exception, and the traceback is in
the captured log.

### Exceptions

Every line logged with an exception, from any logger, carries the traceback without messages. The
`exception` field keeps every frame, with its file, line and source code, and the class of each
exception in the chain, such as `sqlalchemy.exc.IntegrityError` caused by
`psycopg.errors.CheckViolation`. It never holds an exception's message.

For a database error, the line also has `sqlstate`, `constraint` and `table`, when Postgres reports
them. They name the schema object that failed, for example `23514`, `runs_status_known` and `runs`.

Handled exceptions are not affected: code that catches an exception on purpose logs the fields it
chooses with `extra=`, as `push failed` does with `status` and `error`.

### Push failures

`dispatch` in `office/notifications/delivery.py` wraps each call to the push transport. It logs
`push failed` in two cases:

- The push service answers outside 2xx. The line has the `status`.
- The transport raises. The line has `error`, the exception's class name.

The delivery then retries as before.

### Privacy rule

Logs never contain:

- Emails or display names
- Passwords, temporary passwords, session tokens or CSRF tokens
- Push endpoint URLs, encryption keys or notification payloads

Code follows the rule by logging only IDs and small enumerations. The formatter never writes an
exception's message, because a message can hold any of these values. A Postgres constraint error,
for example, quotes the failing row, and a push transport error quotes the endpoint URL.
SQLAlchemy's `hide_parameters` also keeps bound values out of database error messages, and Pydantic
settings use `hide_input_in_errors`. Frames show source code only, so code must not hold personal
data as literals.

Tests enforce the rule. `backend/tests/test_log_privacy.py` signs in with known synthetic
credentials, fails a sign-in, fails two pushes and raises an unhandled exception in a signed-in
request, then asserts that none of those values appear in the captured lines. Add new failure
paths to that test when they log.

### Upgrade path

FastAPI's native OpenTelemetry support is the upgrade path once there is a collector to send
traces to. Until then, request IDs and JSON lines are the only correlation, and OpenTelemetry is out
of scope.

## Decisions

### JSON lines over readable text

**Reason:** Each line is one record that tools such as `jq`, CloudWatch or Loki parse without a
custom pattern, and a field such as `request_id` or `delivery_id` is a filter, not a substring
search. Tracebacks stay inside one line instead of splitting across many.

**Rejected:** Readable text lines, which are easier to scan in a terminal but need a parsing pattern
per format and break multi-line tracebacks apart. A logging library such as `structlog`, which adds
a dependency for what the standard library's formatter already does here.

### Tests over a redaction filter

**Reason:** Each logging call chooses its fields, so a test that exercises the failure paths with
known values and asserts they are absent catches a leak in the commit that adds it.

**Rejected:** A regex filter that redacts emails, tokens and URLs from every line. It cannot
recognize display names or payload text, it gives false confidence, and it hides the mistake
instead of failing on it.

### Log tracebacks without messages

**Reason:** A logged traceback comes from a failure nobody anticipated, so nobody has checked its
messages. Postgres quotes the failing row in a constraint error, which can hold a run title, an
email or a push endpoint. Frames and exception classes still show where and what failed, and the
database codes name the constraint. Applying this in the formatter covers request failures, worker
failures and uvicorn's own tracebacks alike.

**Rejected:** Keeping messages and removing only Postgres's `DETAIL` line, which leaves every other
message that quotes data, such as a push transport error. Logging only the exception class, which
drops the frames and with them where the failure happened. Removing messages only from the request
middleware's line, which leaves worker and uvicorn tracebacks with full messages.

### Catch unhandled exceptions in the middleware

**Reason:** One component owns the request ID and the error record, so each unhandled exception
produces exactly one record with the request ID, under any server, and a test asserts it.

**Rejected:** FastAPI's `exception_handler(Exception)`, the pattern Starlette documents. Starlette
runs that handler in `ServerErrorMiddleware` and then re-raises, so that the server logs the
error. Either the handler logs and uvicorn logs the same exception again, or uvicorn's record is
the only one and no test can see it, because `TestClient` raises the exception instead. Filtering
uvicorn's duplicate by its message text was rejected as fragile.

### Read the route template from FastAPI's selected route

**Reason:** FastAPI records the route it selected in the request scope, so the template is exact
for every routed request, including routes added in tests.

**Rejected:** Matching the path against `app.routes` in the middleware, which would also name the
route of requests rejected before routing. FastAPI keeps included routers in an internal wrapper,
so the match would depend on private classes.
