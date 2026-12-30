# 05: Move the rules for leaving and deletion

Status: done
Blocked by: 03

Parent: [Run lifecycle](../spec.md)
Spec stories: 6, 7, 8, 12

**What to build:** When a colleague leaves, is removed or is deleted, account code only reports it. The Run module decides what happens to the Run and to that person's request. Nothing changes for colleagues.

## Acceptance criteria

- [x] `member_left(db, account_id, actor_id, now)` in `office/runs/lifecycle.py` closes overdue Runs first. If the person is the runner of the active Run, it cancels the Run with the reason "The runner's office membership ended." Otherwise it withdraws the person's request if the Run is accepting requests.
- [x] `member_erased(db, account_id)` increases `revision` on a shopping Run that contains the person's request, and clears the notes on all their requests.
- [x] Account code no longer imports the Run, request or request line models, and no longer calls `close_due_runs` or changes a Run or a request.
- [x] The order is unchanged: last-administrator check, `member_left`, end of membership and permissions, end of sign-ins. For deletion, `member_erased` runs before the account is deleted, also for someone who left earlier.
- [x] The clock is still read after the account is locked.
- [x] Direct tests cover the runner leaving in both active statuses, another colleague leaving in both, and leaving exactly at the deadline. They check the status, `revision`, the request and the push messages.
- [x] Direct tests cover deletion with a request in a shopping Run (`revision` rises by one, notes are gone) and in an ended Run (`revision` is unchanged, notes are gone).
- [x] The existing tests for leaving, deletion and simultaneous actions pass without changes to what they expect.
- [x] `runs.md` describes both functions and why account code only reports.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `fc35696`. `member_left` uses `active_run` from ticket 04 since `f3664fb`.
- Leaving and deletion are covered by the backend tests, not by the browser check.
- The Sonar scan of the finished branch passed on 2026-12-30, with 567 backend tests.
