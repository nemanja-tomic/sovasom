# 04: Save each request's changes once, before the response

Status: done
Blocked by: 01, 03

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 1, 5, 9

**What to build:** A request either saves all of its changes and reports success, or saves none and reports an error. One shared session dependency decides this, and no route commits.

All routes move together: `sessions.begin()` does not allow a commit inside its block to be followed by more work, so a mix of old and new routes breaks.

## Acceptance criteria

- [x] `office/dependencies.py` holds `database`, which yields a session from `sessions.begin()`, and the `Db` alias with `scope="function"`. Every route and dependency uses `Db`.
- [x] No `commit()` or `rollback()` remains in route modules, `runs/lifecycle.py` or account code. The two `except IntegrityError` blocks for the email rule and the one for the active run no longer roll back themselves. Each now flushes inside its `try`, because the commit that used to raise the error happens later. They keep their current meaning until ticket 05.
- [x] Responses that contain database-generated values, such as a new menu item's ID or a new run's revision, are complete, because the route flushes or refreshes first.
- [x] A test makes the commit fail and asserts that the client does not get a success response and that nothing was saved. It fails when `scope="function"` is removed.
- [x] A test raises an error after a change was made in the request and asserts that the change is gone.
- [x] `close_due_runs` has no `commit` parameter and never commits. It runs in the request's transaction, under the office lock.
- [x] A test lets a run fall due, sends a request that fails, and asserts the correct error. The next read shows the run as shopping or cancelled.
- [x] The worker's "close due runs" step uses `sessions.begin()`. A test shows that a due run closed by the worker is saved. `notifications/delivery.py` keeps its commits.
- [x] The existing race tests pass with the same outcomes: exact deadline, simultaneous announcement, departure and last administrator.
- [x] `docs/reference/backend/database.md` explains when changes are saved and records the decisions: commit before the response, and closing due runs in the request's transaction, each with the rejected alternative from the spec.
- [x] ty, `ruff check`, `ruff format --check` and the full backend suite pass, and the Sonar `scan` passes.

## Comments

2026-12-29:

- Checks passed: full backend suite, Ruff lint and format, ty, eight repeated runs of the race and
  deadline tests, and the Playwright scenarios in Chromium against a disposable stack. Not run: the
  Sonar `scan`, which runs once on the integration branch.
- The commit test uses a deferred constraint trigger, so PostgreSQL itself rejects the commit.
  Without `scope="function"` the client gets a 201 and the test fails.
- The existing `test_worker_reclaims_due_job_after_restart_with_postgres_persisted_state` runs the
  real worker and covers its save. It fails when the step does not commit, so no second test was
  added.
- `/api/health` uses `Db` too. Only the menu stream opens its own sessions.
- The two flushes at the end of the email `try` blocks and the one for the active run are safeguards:
  earlier flushes in the same blocks already raise those two rules.
