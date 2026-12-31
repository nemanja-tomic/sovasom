# 05: Read runs, history and colleagues without the office lock

Status: done
Blocked by: 04

Parent: [Office access](../spec.md)
Spec stories: 1, 3, 4, 8, 16

**What to build:** Opening or refreshing the active run, run details, run history and the colleague list no longer waits for other people's changes. A run whose deadline has passed is still closed before anyone sees it, and every change is still checked under the lock.

Read [ADR 0002](../../../docs/adr/0002-one-office-lock.md) first.

## Acceptance criteria

- [x] `GET /api/office/runs/active`, `GET /api/office/runs/{run_id}` and `GET /api/office/runs/history` use `OfficeMember`. `GET /api/office/colleagues` uses the new name `Administrator`, which doesn't take the lock.
- [x] `close_due_runs` looks for a due run without the lock and without loading `Run` objects, and returns when there is none. Otherwise it takes the lock, looks again and closes the runs that are still due.
- [x] A test holds the lock in another transaction and shows that all four reads answer meanwhile when no run is due.
- [x] A test shows that a read of an overdue run waits for the lock and then returns the closed run.
- [x] A test shows that a run whose deadline was extended while a read waited for the lock is not closed.
- [x] Every route that changes something still takes the lock. The tests for simultaneous actions, exact deadlines, leaving and deletion pass unchanged.
- [x] `test_history_read_rechecks_session_after_concurrent_deletion` is replaced by a test that shows that the next read after a deletion is refused with `sign_in_required`.
- [x] A read loads the run before its shopping list, and a comment says why.
- [x] `database.md`, `runs.md` and `worker.md` describe when the lock is taken and link to ADR 0002. `access.md` says that a route that only reads uses a name without `Locked`.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `4cf42bd`. A read passes the clock to `close_due_runs`, because a new deadline can also pass while the read
  waits for the lock.
- One more existing test changed: `test_a_permission_removed_while_waiting_for_the_office_lock_no_longer_counts` now
  creates a colleague, because the colleague list no longer waits for the lock.
- Playwright MCP check, 2026-12-31, on a disposable stack: with the office lock held for 30 seconds, the active run,
  the history and the colleague list answered in 13 to 16 ms.
- The Sonar scan of the finished branch passed on 2026-12-31, with 639 backend tests.
