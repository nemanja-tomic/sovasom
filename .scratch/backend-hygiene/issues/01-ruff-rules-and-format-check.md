# 01: Widen Ruff rules and enforce formatting

Status: ready-for-agent
Blocked by: None

Parent: [Backend hygiene](../spec.md)
Spec stories: 2

**What to build:** Enable Ruff FAST, RUF, DTZ, BLE and PT, fix their findings, and enforce `ruff format --check` in the pre-commit hook and CI.

## Acceptance criteria

- [ ] `[tool.ruff.lint] select` adds FAST, RUF, DTZ, BLE and PT. TRY and ANN stay disabled.
- [ ] `accounts/routes.py` uses `Annotated` dependencies (16 FAST002 hits at grilling time) and the B008 per-file ignore is removed.
- [ ] RUF findings are fixed, including unused `noqa` comments, unused unpacked variables and mutable class defaults. No new blanket ignores.
- [ ] Each BLE001 site is either narrowed, logs with the exception, or carries `noqa: BLE001` with a stated reason. Sites that ticket 06 will switch to `logger.exception` say so in the reason.
- [ ] `ruff format` is applied (2 files at grilling time), and `uv run --frozen ruff format --check` runs in `.husky/pre-commit` and the CI backend job. A failure blocks the commit.
- [ ] `AGENTS.md` (Commit checks) and `backend/AGENTS.md` (Development tools) require the Ruff format check.
- [ ] `docs/reference/backend/tooling.md` is created with the rule set, the format check, and Decisions explaining why TRY and ANN wait.
- [ ] `ruff check`, `ruff format --check` and the affected backend tests pass, and the Sonar `scan` passes.

## Comments
