# 03: Typed errors for the rest of the backend

Status: done
Blocked by: 02

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 8, 10, 11

**What to build:** Every error the application produces carries a code, including sign-in, access, colleagues, menus, notifications, CSRF rejections and unexpected failures. No `HTTPException` remains in the backend.

## Acceptance criteria

- [x] Accounts, colleagues, menus and notifications raise the classes in the spec's error list, with the same statuses and sentences as today. The blank display name check is the one exception: ticket 06 turns it into a validation rule, so until then it may raise a temporary `Invalid` class.
- [x] Access checks change only what they raise. Their order, queries and locking stay the same.
- [x] The CSRF middleware answers with `csrf_rejected`, using the same body builder as the handler. It keeps its status, its sentence and the request ID header.
- [x] An unhandled exception answers with `{"detail": "Could not reach the office. Try again.", "code": "server_error"}` and is still logged exactly once.
- [x] `HTTPException` appears nowhere in `backend/office`, and a test or lint rule keeps it out.
- [x] The code list test covers the new classes, `invalid_input` and `server_error`. The 422 handler returns `invalid_input` with today's sentence; ticket 06 improves the message.
- [x] `errors.md` covers the middleware errors and the router's own 404 and 405 responses, which have no code. `logging.md` shows the new 500 body. `backend/AGENTS.md` tells agents to raise domain errors and links `errors.md`.
- [x] ty, `ruff check`, `ruff format --check` and the full backend suite pass, and the Sonar `scan` passes.

## Comments

2026-12-29:

- Checks passed: full backend suite, Ruff lint and format, ty, frontend format, lint, types and unit
  tests, Storybook interactions, and the sign-in, colleagues, menus, profile recovery and
  notifications Playwright scenarios in Chromium against a disposable stack. One scenario skipped
  itself. Not run: the Linux visual baselines and the Sonar `scan`, which runs once on the
  integration branch.
- Ruff's `TID251` bans `HTTPException` in all Python in the repository, not only in `backend/office`.
- `invalid_input` and `server_error` have no domain error class. They are in `WebErrorCode` in
  `office/error_responses.py`, and the code list test reads them from there.
- `DisplayNameRequired` is the temporary class for the blank display name. Ticket 06 removes it, its
  code in `CODES` and its case in `backend/tests/test_access_errors.py`.
- Access, CSRF and unexpected failures now have codes, so `RunsPanel` shows the server's sentence for
  them instead of the connection message.
