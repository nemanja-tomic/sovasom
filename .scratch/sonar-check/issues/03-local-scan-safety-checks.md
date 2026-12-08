# 03: Local scan safety checks

Status: done
Type: task
Blocked by: 02

Part of the [Sonar check spec](../spec.md).

## What to build

The local `scan` command refuses to run whenever its result could differ from what the
build server will see after the push, or whenever the branch cannot be traced to a spec.
Each refusal happens before any container starts and explains what to do next.

## Acceptance criteria

- [ ] It refuses when the working tree has uncommitted or untracked changes.
- [ ] After fetching, it refuses when the branch does not contain the latest `origin/main`.
- [ ] It refuses branch names matching SonarQube Cloud's long-lived pattern (`branch-*` or `release-*`).
- [ ] It refuses when no spec exists in the issue tracker for the feature slug equal to the branch name.
- [ ] The `main` command does not apply these checks.
- [ ] No container is started and nothing is uploaded when a check refuses.
- [ ] CLI tests with real temporary git repositories and a synthetic `origin/main` cover each refusal and a run that passes every check.
- [ ] Ruff and the script's tests pass.
