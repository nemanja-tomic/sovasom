# 08: Fail on model/migration drift

Status: done
Blocked by: 03

Parent: [Backend hygiene](../spec.md)
Spec stories: 15

**What to build:** A backend test that migrates an empty database to head and fails on any difference between the models and the migrated schema, and fixes any drift it finds.

## Acceptance criteria

- [x] A pytest test in the backend suite migrates a fresh test database to head and runs Alembic's metadata comparison against `Base.metadata` with every model registered. It fails with the list of differences when any exist.
- [x] Any drift found on first run (for example around `runs.runner_id` nullability) is fixed in the models or with a new migration, whichever matches production's actual schema.
- [x] The test runs in CI and `sonar-check scan` through the existing suite, with no new CI step.
- [x] A deliberate model change without a migration makes the test fail (shown once while developing, not committed).
- [x] `docs/reference/backend/database.md` is created with the drift test: what it covers, and that Alembic does not compare CHECK constraints or names. Its Decisions cover a suite test over a separate CI step.
- [x] ty, `ruff check`, `ruff format --check` and the backend suite pass, and the Sonar `scan` passes.

## Comments

- 2026-12-23: Implemented, uncommitted for review.
  - `backend/tests/test_schema_drift.py`: `test_migrated_schema_matches_models` migrates an empty database to head and runs `compare_metadata` against `Base.metadata` with type and server-default comparison on, failing with the list of differences.
  - "Every model registered": new `register_models()` in `office/database.py` imports every `office/<feature>/models.py` found by path; `migrations/env.py` and the test both call it, replacing env.py's five `noqa: F401` imports. `pkgutil.walk_packages` was tried first and silently skipped `office/requests/` (no `__init__.py`), dropping `requests` and `request_lines`. `test_register_models_covers_every_table_the_processes_load` guards this: in a fresh interpreter it fails on any table that `office.app` or an `office-*` script loads but `register_models()` does not. It was red against the `pkgutil` version.
  - No drift on first run: `0012_account_deletion` already made `runs.runner_id` nullable, so no model or migration changed.
  - Deliberate drift, shown once and reverted: an unmigrated `runs.probe` column and `runs.title` widened to 200 failed the test with `add_column` and `modify_type`. Probes also confirmed Alembic ignores added or renamed CHECK constraints, primary-key changes and foreign-key names, and catches a renamed unique constraint; `database.md` records this.
  - `docs/reference/backend/database.md` created and linked from `docs/development.md`.
  - ty, `ruff check`, `ruff format --check` and the full backend suite (405) pass. The Sonar `scan` refuses a dirty tree, so it waits for the commit and the status stays `ready-for-agent`.
- 2026-12-24: Rebased `backend-hygiene` onto `main` at 2e15e7f (conflicts in `test_runs.py` imports and `runs/routes.py` `reminders_enabled`/`request_cards`, both kept). Fixed Ruff findings in tests that came from `main` (RUF059, I001, PT006, one format). The drift test passes with `main`'s migrations `0013` and `0014`. Sonar `scan` passed on `backend-hygiene` at 2bea693 (quality gate OK; 420 backend and 123 frontend tests).
