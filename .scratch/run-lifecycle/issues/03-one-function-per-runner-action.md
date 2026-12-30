# 03: One function for each action on a Run

Status: done
Blocked by: 02

Parent: [Run lifecycle](../spec.md)
Spec stories: 1, 2, 3, 5, 10, 14

**What to build:** Announcing a Run, changing its deadline, closing early, recording an unavailable quantity, collecting and cancelling are each one function in `office/runs/lifecycle.py`. The function closes overdue Runs, checks the rules, makes the change, increases `revision` and saves the push messages. The routes only read the input and build the response. Nothing changes for colleagues.

The spec has the function list, the order of the checks, and the tables of results and extra work.

## Acceptance criteria

- [x] The six functions exist and hold all checks for their action. The routes for these actions don't check permission, revision or status, and don't change a Run, a request line or a push message themselves.
- [x] Errors, messages, codes and the order of the checks are the same as before.
- [x] Every change follows the spec's table for `revision` and push messages. `revision` increases before a joined update is saved.
- [x] Announcing keeps the `constraint_errors({...})` block around the flush that inserts the Run, with the mapping written inside the call.
- [x] `reschedule_closing_reminders(db, run, now)` in the notifications code holds the reminder changes that were in the deadline route, and `change_deadline` calls it. The test for a failed reminder after extending and shortening the deadline still passes.
- [x] `lifecycle.py` imports the notifications code at the top of the file.
- [x] Generating Run titles is in its own file in `office/runs/`.
- [x] A new test file calls the functions directly, with real PostgreSQL and no HTTP. It covers every box in the spec's action table. Where the action works, it checks that `revision` rose by exactly one and which push messages were saved, including none.
- [x] Direct tests also cover the wrong actor, an outdated revision and an administrator cancelling someone else's Run.
- [x] The existing HTTP tests for these actions pass without changes to what they expect.
- [x] `backend/AGENTS.md` has the rule: change a Run only through `office/runs/lifecycle.py`.
- [x] `runs.md` has the two tables, how to add an action, and the decisions on one function per action and on calling the push code directly, each with its rejected alternative.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Notes

`cancel_active_run` is also called when a runner leaves the office. Keep that call working here; ticket 05 moves it.

## Comments

- Commit `5dffb3e`. The only edit to an existing test is the import of `generated_title`, which moved to
  `office/runs/titles.py`.
- The code review renamed `cancel_active_run` to `apply_cancellation` (`a377370`), because it checks no rules.
- The Sonar scan of the finished branch passed on 2026-12-30, with 567 backend tests.
