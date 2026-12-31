# 01: Define roles once and add typed names for the clock and settings

Status: done
Blocked by: None

Parent: [Office access](../spec.md)
Spec stories: 14, 15

**What to build:** The two roles are defined once instead of typed by hand, and routes get the clock and the settings through names that the type checker understands. Nothing changes for colleagues.

This comes first because ticket 02 changes the same route signatures.

## Acceptance criteria

- [x] `Role` is a `StrEnum` next to the `Grant` model, with `administrator` and `menu_maintainer`. Python code in `backend/office` that sets or compares a role uses it, including `office-setup`, administrator recovery and `office/runs/lifecycle.py`. SQL text in the model's constraint may keep the literal text.
- [x] A test checks that the values of `Role` are the ones that the database rule `grants_role_known` allows, like the test for `RunStatus`.
- [x] `Clock` and `AppSettings` are in `office/dependencies.py`. `Clock` gives the route a function that returns the current `datetime`, not a time.
- [x] Routes use these names instead of `request.app.state.now` and `request.app.state.settings`. A route that needed `Request` only for these no longer takes it. The access checks themselves may keep the old form until ticket 02.
- [x] Each route still reads the time at the same moment as before: after it holds the office lock and, when ending a membership, after it locks the account.
- [x] Tests still replace the clock through `create_app(settings, clock=...)`, and no existing test changes what it expects.
- [x] The column type, database rule, migrations and API responses are unchanged. The model/migration drift test passes without a new migration.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass.

## Comments

- Commit `d5f493d`. `Grant.role` stays typed as `str`, like `Run.status`, and the column stays `String(32)`.
- Signing in now reads the clock once instead of twice in a row, still after it locks the account.
- The Sonar scan of the finished branch passed on 2026-12-31, with 639 backend tests.
