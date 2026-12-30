# 02: Close Runs from their own deadline

Status: done
Blocked by: 01

Parent: [Run lifecycle](../spec.md)
Spec stories: 2, 9

**What to build:** The Run's own closing deadline alone decides when requests close. The separate table of closing jobs is gone. A Run that nobody used ends at its closing deadline in the history, even if the server was off at that moment.

Example: the deadline is 10:15 and the server is off until 13:00. Today the history says the Run ended at 13:00. After this ticket it says 10:15.

## Acceptance criteria

- [x] `close_due_runs` finds Runs that are accepting requests with `closes_at <= now`. It still takes the office lock first and never commits.
- [x] The `RunCloseJob` model and every use of it are removed.
- [x] A new migration drops `run_close_jobs`. Its downgrade recreates the table, its unique `run_id` and its index, and fills it from the Runs as the spec describes.
- [x] A test upgrades, downgrades and upgrades again with one Run that is accepting requests and one ended Run, and checks the refilled rows.
- [x] An overdue Run without requests gets `ended_at` equal to its `closes_at`. A test closes it well after the deadline, once through a read and once through `close_due_runs`.
- [x] Closing early without requests, collecting and cancelling still use the time of the action.
- [x] Existing history rows are not changed by the migration.
- [x] The tests that read the removed table now check the Run instead. The test that starts a real worker still shows that a worker closes an overdue Run after a restart.
- [x] `database.md` and `worker.md` no longer describe a closing job. The reasons for removing the table, the rejected alternative and the two accepted costs are recorded in a new `docs/reference/backend/runs.md`, linked from `docs/development.md`.
- [x] The history entry of an unused, overdue Run is checked in the running app with Playwright MCP.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `94c0cb1`. For Runs that no longer accept requests, the downgrade fills `completed_at` with the earlier of
  `closes_at` and `ended_at`. The spec left that value open.
- Playwright MCP check, 2026-12-30, on a disposable stack: a Run with a closing deadline of 00:25:58 and no requests,
  with the server stopped until 00:30:03, ends at 00:25:58 in the history.
- The Sonar scan of the finished branch passed on 2026-12-30, with 567 backend tests.
