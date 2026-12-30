# 04: Close overdue Runs on every read

Status: done
Blocked by: 03

Parent: [Run lifecycle](../spec.md)
Spec stories: 4, 11

**What to build:** Code that asks for a Run always gets its up-to-date status. A Run whose deadline has passed is closed first, without the caller asking for it. Nothing changes for colleagues.

## Acceptance criteria

- [x] `active_run(db, now)`, `get_run(db, run_id, now)` and `require_open_run(db, run_id, now)` are in `office/runs/lifecycle.py`. Each closes overdue Runs before it answers.
- [x] `get_run` raises `RunNotFound` for an unknown Run. `require_open_run` raises `RequestsClosed` for an unknown Run and for one that is not accepting requests, as today.
- [x] The active Run and Run details routes use the first two. Submitting, editing and withdrawing a request use the third. The actions from ticket 03 use `get_run` instead of repeating its steps.
- [x] No route module calls `close_due_runs`.
- [x] The clock is read after the office lock is held. The tests for request changes at the exact deadline pass unchanged.
- [x] Direct tests cover the three functions for a Run exactly at its deadline, with and without requests.
- [x] Run history and reading one's own request still don't close overdue Runs.
- [x] `database.md` and `runs.md` say that reading a Run closes overdue Runs, and list the functions to use.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commits `ffd2dc0` and `f3664fb`. `require_open_run` no longer compares the time with the deadline itself, because
  overdue Runs are always closed just before that check.
- The Sonar scan of the finished branch passed on 2026-12-30, with 567 backend tests.
