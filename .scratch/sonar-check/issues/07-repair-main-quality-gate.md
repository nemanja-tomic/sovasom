# 07: Repair the main quality gate

Status: ready-for-agent
Type: task
Blocked by: None

Part of the [Sonar check spec](../spec.md).

## Acceptance criteria

- Sonar imports Python coverage from the scanner container, including hits from the scanner CLI tests. Confirm frontend LCOV import and preserve the coverage scope for application code and operator scripts.
- Both CI jobs use a commit-pinned setup action, hardened dependency installation, and generated credentials for disposable PostgreSQL. Allow a source build only for the locked `http-ece` package and verify the installs with empty caches on Ubuntu.
- The branch scan passes before this ticket is marked done. The release scan on `main` confirms an A security rating and at least 80% coverage on new code.
