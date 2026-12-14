# 03: Fail fast and reuse coverage in `scan`

Status: ready-for-agent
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

- [ ] Each preflight failure exits before any test suite, with an actionable message
- [ ] Frontend suite runs first
- [ ] Coverage reuse works on an unchanged commit and is skipped otherwise
- [ ] Tests in `backend/tests/test_sonar_check*.py` cover preflight, order and reuse
- [ ] `docs/reference/sonarqube-cloud.md` refusals table and workflow updated
