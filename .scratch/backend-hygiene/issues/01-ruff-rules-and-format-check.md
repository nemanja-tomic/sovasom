# 01: Widen Ruff rules and enforce formatting

Status: done
Blocked by: None

Parent: [Backend hygiene](../spec.md)
Spec stories: 2

**What to build:** Enable Ruff FAST, RUF, DTZ, BLE and PT, fix their findings, and enforce `ruff format --check` in the pre-commit hook and CI.

## Acceptance criteria

- [x] `[tool.ruff.lint] select` adds FAST, RUF, DTZ, BLE and PT. TRY and ANN stay disabled.
- [x] `accounts/routes.py` uses `Annotated` dependencies (16 FAST002 hits at grilling time) and the B008 per-file ignore is removed.
- [x] RUF findings are fixed, including unused `noqa` comments, unused unpacked variables and mutable class defaults. No new blanket ignores.
- [x] Each BLE001 site is either narrowed, logs with the exception, or carries `noqa: BLE001` with a stated reason. Sites that ticket 06 will switch to `logger.exception` say so in the reason.
- [x] `ruff format` is applied (2 files at grilling time), and `uv run --frozen ruff format --check` runs in `.husky/pre-commit` and the CI backend job. A failure blocks the commit.
- [x] `AGENTS.md` (Commit checks) and `backend/AGENTS.md` (Development tools) require the Ruff format check.
- [x] `docs/reference/backend/tooling.md` is created with the rule set, the format check, and Decisions explaining why TRY and ANN wait.
- [x] `ruff check`, `ruff format --check` and the affected backend tests pass, and the Sonar `scan` passes.

## Comments

- 2026-12-20 (agent): Implemented on branch `backend-hygiene`, uncommitted for developer review. `ruff check`, `ruff format --check` and the full backend suite (339 passed) pass. The last criterion stays open: Sonar `scan` refuses an uncommitted working tree, so run it after committing, then set `Status: done`. BLE001: `verify-backup.py` now catches `OperationalError`; the CLI and script failure handlers carry `noqa: BLE001` because their exception text can hold credentials or private config; the push transport handler in `notifications/delivery.py` is marked for ticket 06.
- 2026-12-20 (agent): Sonar `scan` passed on `backend-hygiene` at 879dae9 (new-code coverage 94.4%, no issues or hotspots). The first scan failed at 57.1% coverage. The fix added failure-path tests for `office/setup.py` and `scripts/certificates.py`, and moved the drill's database wait and sign-in check into `wait_for_database` and `check_recovered_sign_in` in `scripts/verify-backup.py`, tested in `backend/tests/test_verify_backup.py`.
