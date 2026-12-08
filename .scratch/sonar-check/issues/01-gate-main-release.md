# 01: Build server scans `main` with coverage and gates the release

Status: done
Type: task
Blocked by: None (can start immediately)

Part of the [Sonar check spec](../spec.md).

## What to build

Every push to `main` is analysed by the SonarScanner CLI on the build server and includes
backend and frontend unit coverage. A failing quality gate, or an unreachable SonarQube
Cloud, blocks publishing and deployment. This replaces Automatic Analysis.

The Sonar check script is introduced with its `main` command. It generates the coverage
reports and runs the pinned scanner container image, passing the token through the
environment and waiting for the gate. The image version is defined only in the script.
A scanner properties file at the repository root sets:
- the organization and project key
- a fixed project version, which resets the new-code baseline
- whole-repository scope, excluding dependency, virtual-environment, build, Storybook-output, test-artifact, agent-skill and issue-tracker paths
- test classification
- coverage scope: backend application code, operator scripts and frontend source, excluding stories and test setup
- report locations
- the Python version

The verification workflow gains a Sonar job that runs only when called by the release
workflow for `main`. It checks out the full history, provides PostgreSQL as the
verification job does and runs the `main` command. The release workflow makes publishing
depend on it.

The new SonarQube Cloud reference doc covers the one-time owner steps:
- disabling Automatic Analysis
- creating the machine GitHub account and adding it to the organization with Execute Analysis and project Administer
- adding its token as the repository secret

## Acceptance criteria

- [ ] pytest-cov and the Vitest V8 coverage provider are exact-pinned development dependencies, and both lockfiles are updated.
- [ ] Backend coverage is produced as an XML report and frontend Vitest coverage as an LCOV report, and the scanner properties point to both.
- [ ] The `main` command scans without a branch parameter, waits for the quality gate and exits non-zero when the gate fails or SonarQube Cloud cannot be reached.
- [ ] The token is passed only through environment pass-through and never appears in command arguments or output.
- [ ] The SonarQube Cloud host URL defaults to SonarQube Cloud and can be overridden.
- [ ] The Sonar job does not run on pull request events, and publishing in the release workflow depends on it.
- [ ] The scanner configuration contains no secrets or deployment-specific values, and the public configuration check passes.
- [ ] CLI tests run the script as a subprocess with fake `docker` and test runners on `PATH` and a fake SonarQube Cloud API. They cover a passing gate, a failing gate, a test-suite failure that prevents scanning, and token non-disclosure.
- [ ] Ruff, the new tests and the existing backend suite pass, and the frontend checks pass.
- [ ] The owner setup steps are documented in the new SonarQube Cloud reference.
