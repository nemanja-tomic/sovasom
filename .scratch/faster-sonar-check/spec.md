# Faster Sonar check

Status: ready-for-agent

## Problem Statement

A local `scripts/sonar-check.py scan` on the frontend-folder-structure branch took about 1 h 40 min of wall-clock time to reach a passing gate. Most of that was reruns. The script runs the backend coverage suite (about 14 minutes locally) before anything that can fail fast, so a missing frontend dependency or an unreachable SonarQube Cloud each cost a full backend run. The scanner container ignores the corporate CA that the repository's own tooling configures, so it timed out behind the TLS-inspecting proxy and the agent fell back to hand-built scanner runs, one of which omitted the branch name. Each backend test runs the full setup in a subprocess. The scanner image is amd64-only and runs emulated on Apple Silicon, and it discovers `tsconfig.json` files inside the ignored `.scratch/private` folder.

## Solution

Make `scan` fail fast and reuse work, make the scanner work behind a corporate proxy, make the backend suite cheaper per test, narrow the scanner's work, and document the remaining troubleshooting and agent workflow.

## User Stories

1. As a developer, I want `scan` to check frontend dependencies, the SonarQube Cloud connection and the token before it runs any test suite, so that an environment problem fails in seconds.
2. As a developer, I want the fast frontend suite to run before the slow backend suite, so that a frontend failure does not wait for the backend.
3. As a developer, I want a rerun on an unchanged, clean commit to reuse the coverage reports from the previous run, so that a scanner failure does not repeat 14 minutes of tests.
4. As a developer behind a TLS-inspecting proxy, I want the scanner container to trust the CA bundle that `scripts/configure-corporate-ca.sh` exports, so that the scan reaches SonarQube Cloud without manual Docker commands.
5. As a developer, I want the backend suite to set up the database schema and seed data once per run and clone it per test, so that the suite runs several times faster.
6. As a developer, I want the scanner to analyse only the project's own TypeScript config and to run natively when a native image exists, so that analysis takes less time.
7. As an agent, I want a troubleshooting entry for the scanner's "Missing blob" blame failure, so that I can fix it without diagnosis.
8. As a developer, I want agents to run the scan in the background with output written to a log, so that I can see progress during a long scan.

## Implementation Decisions

- `scripts/sonar-check.py` stays the single entry point; CI keeps calling `main` and `test-backend` unchanged in behaviour. Coverage reuse applies to the local `scan` command only.
- CA support reads `SSL_CERT_FILE` (exported by `scripts/configure-corporate-ca.sh`). When unset, the scanner command is unchanged, so CI is unaffected.
- The backend test template lives in `backend/tests/conftest.py`. Tests that need an empty database keep getting one.
- Docs: `docs/reference/sonarqube-cloud.md` is the single source of truth for scan behaviour; the root `AGENTS.md` Sonar section stays a short pointer plus agent workflow rules.

## Testing Decisions

- Script behaviour is covered by the existing tests in `backend/tests/test_sonar_check*.py`, which fake external commands. Add focused cases for new behaviour there.
- Speed claims are measured, before and after, and reported in the ticket's comments.

## Out of Scope

- The `python:S4790` finding on `main` (`scripts/local-tls.py:174`); the developer is handling it in SonarQube Cloud.
- Changing CI workflows beyond what the script changes imply.
