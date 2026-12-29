# 02: Typed errors for runs and requests, read by the frontend

Status: done
Blocked by: None

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 4, 6, 8, 10, 11

**What to build:** Every error from runs and requests carries a stable code beside its sentence, and the run and request screens react to the code. This ticket adds the error base, its six categories and the single handler, then converts the two features. The backend and frontend parts ship together, because the `X-Error-Code` header disappears.

## Acceptance criteria

- [x] `office/errors.py` defines `DomainError` and the six categories without importing FastAPI. The code is derived from the class name in one place.
- [x] One handler turns any `DomainError` into `{"detail", "code"}`, with the status from the category table in the spec.
- [x] The runs and requests features raise the classes in the spec's error list, with the same statuses and sentences as today. Neither feature imports `HTTPException`. Commits before a raise stay until ticket 04.
- [x] `RunAlreadyActive` uses the single sentence from the spec in both places that raise it.
- [x] The `X-Error-Code` header is gone from the backend and the frontend. `ApiError.code` comes from the response body.
- [x] `RequestPanel` locks on `requests_closed`. A test uses a different sentence with that code and still sees the form lock.
- [x] `RunsPanel` shows the simultaneous-announcement notice only for `run_already_active`, shows the server's message for any error that has a code, and keeps the connection message for errors without one. Tests cover all three.
- [x] One backend test holds the full list of codes and fails when a class is added, removed or renamed.
- [x] Stories, mocks and Playwright scenarios that build these errors include the code. The affected workflows are checked in the running app: a stale run action, requests closing during an edit, and announcing while a run is active.
- [x] `docs/reference/backend/errors.md` is created with the response body, the categories, how to add an error, and the decisions with rejected alternatives. `docs/development.md` links it.
- [x] Frontend format, lint, type, unit and Storybook checks pass. ty, `ruff check`, `ruff format --check` and the affected backend tests pass, and the Sonar `scan` passes.

## Comments

2026-12-29:

- Checks passed: full backend suite, Ruff lint and format, ty, frontend format, lint, types and unit
  tests, Storybook interactions, and the run and request Playwright scenarios in Chromium against a
  disposable stack. Not run: the Linux visual baselines and the Sonar `scan`, which runs once on the
  integration branch.
- The running-app check used Playwright scenarios instead of Playwright MCP. The MCP browser keeps
  certificate validation on and this machine has no trusted local CA. `runs.spec.ts` gained one
  scenario per workflow: a stale run action, requests closing during an edit, and an announcement
  that loses the race.
- Until ticket 03 adds codes to access and CSRF errors, `RunsPanel` shows the connection message for
  them, because they have no code yet.
- `RunsPanel` has no announce control: announcing happens in `AnnouncementScreen`, which shows the
  server's sentence. The simultaneous-announcement notice follows the code, but no current action in
  `RunsPanel` can receive `run_already_active`.

Follow-up, 2026-12-29: the simultaneous-announcement notice and its test are removed from `RunsPanel`, as the
developer decided, because no action there can receive `run_already_active`. The criterion above describes the
original scope; the spec has the current behaviour.

Playwright MCP check, 2026-12-29, with the local CA trusted, on a disposable stack and two real tabs:

- A stale "Close requests now" shows "This run changed. Review the latest state and try again." and stays usable.
- Requests closing during an edit lock both request screens. The older form keeps the draft; the cards list the
  change that missed closing.
- When two tabs announce at once, the loser sees the server's sentence and can open the active run.
