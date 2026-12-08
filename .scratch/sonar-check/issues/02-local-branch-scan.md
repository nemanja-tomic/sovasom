# 02: Local scan of a spec branch reports the gate and findings

Status: done
Type: task
Blocked by: 01

Part of the [Sonar check spec](../spec.md).

## What to build

A developer or agent on a spec branch runs the Sonar check script's `scan` command, which
is the default, and learns whether the changes pass the quality gate that the build server
will apply.

The command:
1. Starts a disposable PostgreSQL container with the same image version as the build server, on a free port and with synthetic credentials.
2. Runs the full backend suite with coverage against that container, ignoring any `TEST_DATABASE_URL` already set, then runs frontend Vitest coverage.
3. Removes the container.
4. Scans the current branch as a throwaway SonarQube Cloud branch with the branch's name and waits for the gate.
5. Prints the gate status, one line per new-code issue or unreviewed new-code security hotspot (`path:line rule severity message`), and a link to the branch in SonarQube Cloud.

It exits 0 only when the gate passes. Repeated runs replace the branch's previous analysis.
At this stage the only refusals are a missing `SONAR_TOKEN` and running on `main`. Both
explain what to do next.

## Acceptance criteria

- [ ] `scan` is the default command and scans the current branch as a non-main SonarQube Cloud branch with the same name.
- [ ] The backend suite runs against a disposable PostgreSQL container that is removed whether tests, the scan or the gate fail.
- [ ] A pre-set `TEST_DATABASE_URL` does not affect the run.
- [ ] A failing test suite stops the check before scanning.
- [ ] After the gate result, issues and unreviewed hotspots in the branch's new code are fetched from the SonarQube Cloud Web API and printed one per line, followed by the branch link.
- [ ] The exit code is 0 only when the gate passes.
- [ ] It refuses, with guidance, when `SONAR_TOKEN` is missing or the current branch is `main`.
- [ ] The token never appears in command arguments or output.
- [ ] CLI tests use real temporary git repositories, fake `docker` and test runners on `PATH`, and a fake SonarQube Cloud API. They cover a pass, a fail with findings, container removal on failure, both refusals and token non-disclosure.
- [ ] Ruff and the script's tests pass.
