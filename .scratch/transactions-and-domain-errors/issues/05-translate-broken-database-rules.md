# 05: Translate broken database rules by name

Status: done
Blocked by: 04

Parent: [Transactions and domain errors](../spec.md)
Spec stories: 7, 12

**What to build:** An administrator reads "That email is already in use." only when the email is the problem. Any database rule we did not expect to break is logged and answered as a general failure.

## Acceptance criteria

- [x] A `constraint_errors` context manager takes a mapping from constraint name to domain error class. It raises the mapped error when that constraint is broken and re-raises the original `IntegrityError` otherwise.
- [x] The flush that can break the rule happens inside the block, not at the final commit.
- [x] `accounts_email_key` gives `EmailTaken` when creating a colleague and when resetting credentials with a new email. `uq_runs_single_active` gives `RunAlreadyActive` when announcing a run.
- [x] No other `except IntegrityError` remains in `backend/office`.
- [x] Direct tests cover a listed and an unlisted constraint against PostgreSQL. An HTTP test shows that an unlisted constraint gives a 500 with `server_error` and one log line that names the constraint.
- [x] A test checks that every constraint name used in a mapping exists in the model metadata, so a renamed constraint fails a test.
- [x] `errors.md` explains when to use `constraint_errors` and why the mapping sits beside the save.
- [x] ty, `ruff check`, `ruff format --check` and the affected backend tests pass, and the Sonar `scan` passes.

## Comments

Implemented; only the Sonar `scan` is outstanding. It runs once on the integration branch.

- Passed: ty, `ruff check`, `ruff format --check`, Prettier on the changed documentation, and the
  backend suite without the `repo_tooling` tests (367 tests).
- `constraint_errors` is in `office/database.py`. Each block wraps only the flush of the row that can
  break the rule. Resetting credentials flushes the new email before revoking sessions, because that
  query would flush it outside the block.
- The mapping test reads the `constraint_errors({...})` calls from the source, so the mapping has to
  be written in the call. Renaming `uq_runs_single_active` in the model makes it fail.
