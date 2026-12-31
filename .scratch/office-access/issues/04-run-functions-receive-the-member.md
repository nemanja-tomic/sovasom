# 04: The run functions receive the Member

Status: done
Blocked by: 02

Parent: [Office access](../spec.md)
Spec stories: 11, 14

**What to build:** The actions in `office/runs/lifecycle.py` receive the `Member` that the route already has, so they don't query the person's role again. Nothing changes for colleagues.

## Acceptance criteria

- [x] `announce`, `change_deadline`, `close_early`, `record_unavailable`, `collect`, `cancel` and `require_run` take a `Member` as `runner` or `actor`.
- [x] `require_run` decides whether an administrator may cancel from `actor.roles`. The module no longer imports `Grant`.
- [x] `member_left` and `member_erased` still take account IDs.
- [x] Routes pass `actor`, not `actor.account`, to these functions.
- [x] `test_lifecycle_module.py` creates a `Member` for each person. What its tests expect doesn't change, including an administrator cancelling someone else's run and a colleague who can't.
- [x] The existing HTTP tests pass without changes.
- [x] `runs.md` says in "Add an action" that the function takes the `Member`.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `408d7ce`.
- The Sonar scan of the finished branch passed on 2026-12-31, with 639 backend tests.
