# 03: Fail fast and reuse coverage in `scan`

Status: done
Type: task
Blocked by: 02

Part of the [Faster Sonar check spec](../spec.md).

## What to build

`scan` in `scripts/sonar-check.py` checks everything cheap before any suite runs, runs the frontend suite before the backend suite, and skips both suites when valid coverage reports for the current commit already exist.

- Preflight, after the existing refusals: frontend dependencies installed per the lockfile (for example `npm ls` in `frontend/`), SonarQube Cloud reachable and the token valid (for example `/api/authentication/validate`). Each failure prints the next step.
- Order: frontend coverage, then backend coverage.
- Reuse: record the commit SHA beside the coverage reports after both suites pass. A rerun on the same commit with a clean tree (the existing refusal already enforces this) reuses them and says so. Any other state reruns both suites. Ensure reports from a failed run are never reused.
- `main` (CI) always runs the suites.

## Acceptance criteria

- [x] Each preflight failure exits before any test suite, with an actionable message
- [x] Frontend suite runs first
- [x] Coverage reuse works on an unchanged commit and is skipped otherwise
- [x] Tests in `backend/tests/test_sonar_check*.py` cover preflight, order and reuse
- [x] `docs/reference/sonarqube-cloud.md` refusals table and workflow updated

## Comments

- Preflight runs after the existing refusals: `npm ls --all` in `frontend/` (plain `npm ls` misses missing transitive packages), then `GET /api/authentication/validate`. An unreachable host, a 401/403 or `{"valid": false}` each refuse with the next step. Measured: an invalid token is refused in 4 s; before, it surfaced only after both suites and the scanner (about 9 min).
- `coverage_reports` now runs the frontend suite first for `scan` and `main`, so a frontend failure never starts PostgreSQL or the backend suite.
- After both suites pass, `scan` writes the commit and SHA-256 of `coverage.xml` and `frontend/coverage/lcov.info` to the ignored `coverage/sonar-check.json`. The record is deleted before any suite run, so a failed run is never reused; a changed report or another commit also reruns both suites. `main` never reuses.
- Added `.scannerwork/` to `.gitignore`: a leftover scanner work directory would otherwise make the rerun refuse as untracked changes and defeat the reuse.
- Measured on this machine with `SSL_CERT_FILE` set: full `scan` 563 s (frontend 3 s, backend 190 s, scanner 5 min 52 s), gate OK. Rerun on the same commit reused the reports and took about 6 min (scanner 5 min 51 s), saving the suites and PostgreSQL start (about 3.5 min). The scanner itself is ticket 04.
