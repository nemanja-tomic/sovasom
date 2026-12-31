# 02: One set of access rules for every route

Status: done
Blocked by: 01

Parent: [Office access](../spec.md)
Spec stories: 5, 6, 8, 9, 10, 11, 12, 13

**What to build:** `office/accounts/access.py` holds the access rules, and every route states what it needs with one name from `office/dependencies.py`. Someone who loses access always sees "Your office access is no longer available." A test fails when a route has no access check.

The spec has the rules with their order and errors, the shape of `Member`, and the table of names. Read `frontend/AGENTS.md` before changing the stories.

## Acceptance criteria

- [x] `access.py` has `Member`, the rules and `take_office_lock` as the spec describes, and doesn't import FastAPI.
- [x] `Member` and its roles come from one joined query that always reads current values.
- [x] `CurrentSession`, `SignedInMember`, `OfficeMember`, `LockedMember`, `LockedAdministrator` and `LockedMenuMaintainer` are in `office/dependencies.py`, and all routes use them. The old functions `current_session`, `authenticated_member`, `office_member`, `locked_office_member`, `administrator` and `maintainer` are gone from the feature files.
- [x] Every route that takes the office lock today still takes it. Ticket 05 changes the reads.
- [x] A locked name checks access, takes the lock, and checks again with fresh values and a fresh clock. A visitor who isn't signed in is refused without waiting for the lock.
- [x] `csrf_rejected` is still raised after the sign-in rules and before the membership rules. The middleware's check is unchanged.
- [x] Routes read permissions from `actor.roles`. Run history and office favourites keep their own errors. Until ticket 04, routes pass `actor.account` to the run functions.
- [x] Signing in shares the membership and temporary-password rules. Its errors and their order don't change.
- [x] `OfficeAccessUnavailable` is removed, also from `CODES` in `test_errors.py`. `test_access_lost_while_waiting_for_the_office_lock` expects `office_access_ended` for an ended membership.
- [x] Frontend stories and tests that used `office_access_unavailable` use `office_access_ended` and its message. The screen title "Office access unavailable" stays. If a visual baseline changes, it is updated with the Linux container from `docs/reference/testing.md` and the image is inspected.
- [x] A new test file calls the rules directly and covers every row of the spec's table of rules, the order when several fail, and `has_office_access`.
- [x] A new test goes through all routes, including those of included routers, and fails when one has no access check. The exceptions are the ones in the spec, listed by method and path. Prove that it works by checking a small app with an unprotected route.
- [x] No feature imports from `office/accounts/routes.py` except `app.py` for the router. The import inside `change_password` moves to the top of the file.
- [x] A new `docs/reference/backend/access.md` has the names, the rules, how to choose a check for a new route, and the decisions with their rejected alternatives. `docs/development.md` links to it, `backend/AGENTS.md` has the new rule, and `errors.md` and `database.md` no longer mention the removed functions.
- [x] Apart from the removed code and changed imports, the existing HTTP tests pass without changes to what they expect.
- [x] ty, `ruff check`, `ruff format --check`, the backend suite, and the frontend's format, lint, type, unit and Storybook checks pass.

## Notes

- `stream_session` in the menus feature calls the old functions. Keep it working here. Ticket 03 finishes the menu stream and push delivery.
- `test_history_read_rechecks_session_after_concurrent_deletion` replaces the old `office_member` function. Adapt it here so that it still checks the same thing. Ticket 05 replaces it.

## Comments

- Commit `ca2bc5f`. All 40 routes have the same access checks and take the office lock in the same cases as before.
- Playwright MCP check, 2026-12-31, on a disposable stack: a request that waited for the office lock while the
  membership ended was refused with "Your office access is no longer available."
- Removing a colleague also ends their sign-ins, and that rule comes first. Their open screen therefore shows "Your
  session ended. Please sign in again.", as before this spec. Signing in again shows the message about office access.
- The code review added a test that every route that changes something takes the office lock (`2ea993d`).
- The Sonar scan of the finished branch passed on 2026-12-31, with 639 backend tests.
