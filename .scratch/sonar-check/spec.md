# Sonar check

Status: ready-for-agent

## Problem Statement

Code quality and security findings from SonarQube Cloud only appear after a change has
been pushed to `main`. Today the project relies on SonarQube Cloud Automatic Analysis,
which runs outside GitHub Actions, uses its own configuration, imports no test coverage
and does not gate a release. A developer or coding agent finishing a ticket cannot find
out whether the change will pass the quality gate without pushing it and waiting for the
build server. Findings then arrive after the work is considered complete, and fixing them
costs another push and release cycle.

Developers and agents need a local check that reports exactly what the build server will
report, early enough to iterate on the code until it is clean, without publishing results
for `main` and without any developer needing administrative rights in SonarQube Cloud.

## Solution

Replace Automatic Analysis with a scanner-based analysis that runs identically in two
places: on the build server for every push to `main`, and on a developer's machine before
a ticket is completed. Both use the same pinned scanner container image, the same scanner
properties and the same coverage reports, through one Sonar check script.

Work on a ticket happens on a short-lived local git branch named after the spec's feature
slug. Before the ticket is marked done, the Sonar check script runs the coverage suites,
scans the branch as a throwaway SonarQube Cloud branch, waits for the quality gate and
prints the new-code findings. The agent fixes findings until the gate passes, then sets
the ticket to done, merges the branch into `main` locally, deletes the local branch and
pushes. On the build server, the scan of `main` blocks the release when the gate fails,
and throwaway branches that have since been merged into `main` are deleted automatically.

## User Stories

1. As a coding agent, I want one command that tells me whether my ticket's changes pass the SonarQube Cloud quality gate, so that I can finish tickets without waiting for the build server.
2. As a coding agent, I want the local result to match what the build server will report for the same code, so that a passing local check means a passing release check.
3. As a coding agent, I want the findings in my changes printed as one line each with path, line, rule, severity and message, so that I can fix them without opening the web interface.
4. As a coding agent, I want unreviewed security hotspots in my changes listed alongside issues, so that I know every reason the gate can fail.
5. As a coding agent, I want the command to exit successfully only when the quality gate passes, so that I can rely on the exit code.
6. As a coding agent, I want a link to the branch's SonarQube Cloud page in the output, so that I can open rule details when a one-line finding is not enough.
7. As a coding agent, I want the agent instructions to require a passing Sonar check before a ticket is set to done, so that unfinished quality work is never reported as complete.
8. As a coding agent, I want to stop and ask the developer when the check cannot run because of a missing token, network failure or SonarQube Cloud outage, so that I neither skip the check silently nor loop on an environment problem.
9. As a coding agent, I want to be told never to mark findings as false positive, accepted or safe, so that suppression decisions stay with a human.
10. As a coding agent, I want to be told never to add NOSONAR comments without explicit approval for that specific line, so that suppressions cannot slip into the code.
11. As a coding agent, when I believe a finding is a false positive, I want to stop and explain it to the developer, so that they can review it in SonarQube Cloud.
12. As a developer, I want the check to refuse to run on `main`, so that unpushed code never replaces the analysis of `main`.
13. As a developer, I want the check to refuse to run with uncommitted or untracked changes, so that the scanned code is exactly the code that will be pushed.
14. As a developer, I want the check to refuse to run when my branch is not based on the latest `origin/main`, so that the comparison with `main` matches what the build server will see after I push.
15. As a developer, I want the check to refuse to run on a branch with no matching spec in the issue tracker, so that typos are caught and every SonarQube Cloud branch can be traced to a spec.
16. As a developer, I want the check to refuse branch names that SonarQube Cloud treats as long-lived, so that my throwaway branch is always compared against `main`.
17. As a developer, I want every refusal to explain what to do next, so that I can fix the precondition quickly.
18. As a developer, I want the check to read my SonarQube Cloud token only from the `SONAR_TOKEN` environment variable, so that it never lives in tracked files or the application's `.env`.
19. As a developer, I want the token to stay out of command-line arguments and printed output, so that it does not leak through process listings, shell history or logs.
20. As a developer, I want a clear message when `SONAR_TOKEN` is missing, so that I know how to set it up.
21. As a developer, I want the check to run the backend suite against its own disposable PostgreSQL container using the build server's image, so that coverage matches the build server and my own databases are never touched.
22. As a developer, I want the disposable PostgreSQL container removed even when tests or the scan fail, so that runs leave nothing behind.
23. As a developer, I want the check to ignore any `TEST_DATABASE_URL` already set in my shell, so that a local database never changes the result.
24. As a developer, I want backend and frontend unit coverage generated in the same way locally and on the build server, so that the coverage condition on new code means the same thing in both places.
25. As a developer, I want a failing test suite to stop the check before scanning, so that the gate result never rests on incomplete coverage.
26. As a developer, I want each run to replace my previous throwaway branch analysis, so that branches do not pile up in SonarQube Cloud.
27. As a developer, I want a cleanup command that deletes my local spec branch after I have merged it into `main`, so that trunk-based development stays tidy.
28. As a developer, I want cleanup to refuse to delete a branch that has not been merged into `main`, so that I never lose work.
29. As a developer, I want to run the scanner through Docker, so that I need no locally installed scanner or Java runtime.
30. As a developer, I want the scanner image version pinned in one place, so that local and build server scans cannot drift apart.
31. As a developer, I want urgent fixes to `main` to follow the same branch-and-check flow, so that there is one workflow to learn.
32. As a developer, I want a branch per ticket that I merge and delete before starting the next ticket of the same spec, so that branches stay short-lived.
33. As a team member, I want to need only Execute Analysis permission in the SonarQube Cloud organization, so that nobody needs administrative rights to work.
34. As a team member, I want setup instructions for creating my token and getting organization access, so that I can run the check on my first ticket.
35. As a team member, I want SonarQube Cloud branches that have been merged into `main` deleted automatically, so that I do not need permission to clean them up.
36. As a team member, I want branches that were never merged to expire through SonarQube Cloud's inactive-branch purge, so that abandoned work disappears without manual effort.
37. As the project owner, I want Automatic Analysis replaced by a scanner job in the existing verification workflow, so that the project has exactly one analysis method.
38. As the project owner, I want the build server to scan `main` on every push to `main`, so that the quality gate reflects released code.
39. As the project owner, I want a failing quality gate on `main` to block publishing and deployment, so that releases meet the quality bar.
40. As the project owner, I want a SonarQube Cloud outage to block the release until the job is rerun, so that no release skips the gate.
41. As the project owner, I want the Sonar job to skip pull request events, so that fork pull requests without secrets cannot fail and the unused pull request trigger adds no noise.
42. As the project owner, I want the build server to delete merged throwaway branches only after scanning `main`, so that issue statuses reviewed on a branch carry over to `main` before the branch disappears.
43. As the project owner, I want the build server's token to belong to a dedicated machine account, so that the release does not depend on my personal account and a leaked token is limited to this project.
44. As the project owner, I want that machine account to hold only Execute Analysis and project Administer, so that its token can scan and delete branches but nothing more.
45. As the project owner, I want the new-code baseline reset when scanner-based analysis starts, so that the gate judges only code changed after the switch.
46. As the project owner, I want the new-code period on `main` to accumulate from that baseline until I change the project version deliberately, so that the gate result never changes without a push.
47. As the project owner, I want the analysis to cover the whole repository except vendored, generated and agent-skill paths, so that Terraform, Docker and workflow security findings are kept.
48. As the project owner, I want coverage measured only for application code and operator scripts, so that infrastructure files and stories do not distort coverage.
49. As the project owner, I want the Sonar check documented in the developer checks before finishing, so that humans and agents follow the same procedure.
50. As the project owner, I want the branching strategy in the agent instructions to describe the spec-branch flow, so that agents create, merge and delete branches correctly.
51. As a maintainer, I want the Sonar check script covered by automated tests with synthetic data, so that refactoring it does not break the workflow.
52. As a maintainer, I want the scanner configuration and coverage settings to contain no deployment-specific or private values, so that the public repository rules hold.

## Implementation Decisions

### Analysis method
- Automatic Analysis is turned off in SonarQube Cloud; scanner-based analysis replaces it. The project is on the OSS plan, so non-main branch analysis is available.
- Analysis uses the official SonarScanner CLI container image pinned to an exact version tag. The tag is defined only in the Sonar check script, and the build server calls the same script.
- A scanner properties file at the repository root holds the organization, project key, a fixed project version, source and test definitions, exclusions, coverage report locations and the Python version. It contains no secrets.
- The fixed project version starts a fresh new-code period at the first scanner-based analysis of `main`. The new-code definition stays "previous version", so new code on `main` accumulates from that baseline until someone deliberately changes the version.
- The scope is the whole repository, excluding dependency directories, virtual environments, build and Storybook output, test artifacts and reports, agent skill copies and the issue tracker. Backend, frontend and operator-script tests are classified as tests. Coverage applies to backend application code, operator scripts and frontend source, excluding stories and test setup.

### Sonar check script
A new Python operator script, run through `uv run --frozen`, with four commands:

- `scan` (default, local): checks preconditions, runs the coverage suites, scans the current branch as a SonarQube Cloud branch named after it, waits for the quality gate, prints findings and exits 0 only when the gate passes.
- `main` (build server): runs the same scan for `main` without the branch parameter and without the local preconditions, waits for the gate and fails when it does not pass.
- `prune-merged` (build server): lists the project's non-main SonarQube Cloud branches and deletes each one whose analysed commit is an ancestor of the current `main` commit. It runs after the `main` scan.
- `cleanup` (local): deletes the current spec branch's local git branch after confirming that it has been merged into `main`. It does not touch SonarQube Cloud.

Local preconditions for `scan`, each refusing with an actionable message:
- `SONAR_TOKEN` is set.
- The current branch is not `main`.
- The working tree has no uncommitted or untracked changes.
- The branch contains the latest `origin/main` after a fetch.
- The branch name does not match SonarQube Cloud's long-lived pattern (`branch-*` or `release-*`).
- A spec exists for the feature slug equal to the branch name.

Coverage:
- Backend: the full pytest suite runs with pytest-cov, producing an XML report.
- Frontend: Vitest runs with the V8 coverage provider, producing an LCOV report. Storybook and Playwright suites are not part of coverage.
- Locally, the backend suite runs against a disposable PostgreSQL container using the same image version as the build server, on a free port, with synthetic credentials. The script sets `TEST_DATABASE_URL` itself and always removes the container.
- A failing suite stops the check before scanning.

Scanning and reporting:
- The scanner container receives the token through environment pass-through, never as an argument value. The repository is mounted so that git metadata is available.
- The scanner waits for the quality gate.
- After the scan, the script queries the SonarQube Cloud Web API for the gate status, the branch's new-code issues and its unreviewed new-code security hotspots. It prints the gate status, one line per finding and a link to the branch.
- The SonarQube Cloud host URL defaults to SonarQube Cloud and can be overridden, which is also how tests reach a fake API.

Dependencies: pytest-cov and the Vitest V8 coverage provider are added as exact-pinned development dependencies, with lockfiles updated.

### Build server
- A Sonar job is added to the verification workflow. It runs only when the workflow is called from the release workflow on a push to `main`, never on pull request events. Publishing depends on it, so a failing gate or an unreachable SonarQube Cloud blocks publishing and deployment.
- The job checks out full git history, which is needed for SCM data and the ancestry checks in `prune-merged`. It starts PostgreSQL as the verification job does, generates both coverage reports, runs the `main` command and then `prune-merged`.
- Its `SONAR_TOKEN` secret belongs to a dedicated machine GitHub account that is a member of the SonarQube Cloud organization. That account holds Execute Analysis and Administer on this project only. Branch deletion requires a user token with project Administer, and organization-scoped tokens cannot delete branches.

### Workflow and instructions
- Branching strategy in the agent instructions: work on each ticket happens on a local branch named after the spec's feature slug. When the ticket is done, it is merged into `main` locally, the local branch is deleted, and `main` is pushed. The next ticket of the same spec recreates the branch. Urgent fixes use the slug of the spec they fix.
- Agent instructions require a passing `scan` before setting a ticket to `Status: done`. A failing gate means the agent keeps fixing. If the check cannot run, the agent stops and asks the developer.
- Agents never change issue or hotspot statuses and never add NOSONAR without explicit per-line approval. A suspected false positive is raised with the developer, who decides in SonarQube Cloud.
- Developer documentation gains a SonarQube Cloud setup reference covering personal token creation, organization membership with Execute Analysis, exporting `SONAR_TOKEN` without saving it in shell history, and the commands. It is linked from the developer checks before finishing. The reference also covers the one-time owner steps: disabling Automatic Analysis, creating the machine account and granting its permissions, and adding the repository secret.

### SonarQube MCP server
- The repository's MCP configuration includes the official SonarQube MCP server, run from a pinned container image over stdio, so agents can look up findings, rule details, gate conditions, coverage gaps and duplications while fixing a failing Sonar check.
- It runs in read-only mode with only lookup toolsets enabled, fixed to this project's organization and project key. Snippet analysis is not enabled.
- It reuses each developer's `SONAR_TOKEN` through environment forwarding; no extra token is needed.
- The Sonar check `scan` command remains the only gate for completing a ticket.

## Testing Decisions

- Tests exercise only the Sonar check script's command-line interface, run as a subprocess. They assert observable behavior: exit codes, printed findings and messages, external calls made and branches deleted. They do not test internal functions or the scanner itself.
- Test setup:
  - git is real, using a temporary repository with a synthetic `origin/main` and spec files.
  - docker is a fake executable on `PATH` that records its arguments and can simulate PostgreSQL startup, test, scanner or gate failure.
  - The SonarQube Cloud Web API is a local fake HTTP server, reached through the host URL override. It serves gate status, issues, hotspots and branch lists, and records deletions.
  - The test runners invoked for coverage are faked in the same way, so tests stay fast and deterministic.
- Cases to cover:
  - Each precondition refusal.
  - Missing token.
  - A passing gate.
  - A failing gate with issue and hotspot lines.
  - A test failure that prevents scanning.
  - PostgreSQL container removal on failure.
  - The token never appearing in recorded arguments or output.
  - `main` mode skipping the local preconditions.
  - `prune-merged` deleting only ancestors of `main` and leaving unmerged branches.
  - `cleanup` refusing an unmerged branch and deleting a merged one.
- All data is synthetic, following the public repository rules: fictional organization, project and token values.
- Prior art: the operator-script CLI tests, which use fake tools on `PATH` that log JSON lines and run the script through `subprocess`, and the public configuration check tests, which use real temporary git repositories.
- The workflow change, agent instructions and documentation have no automated tests. They are verified by the first build server run on `main` and by one manual local scan by the project owner.
- Required local checks: Ruff, the new script's tests and the existing backend suite. Frontend checks run because frontend dependencies and test configuration change.

## Out of Scope

- Pull request analysis and pull request decoration; the project does not use pull requests.
- Running the Sonar check from git hooks.
- Local-only analysis that publishes nothing as a replacement for the Sonar check, such as SonarQube MCP snippet analysis or SonarQube for IDE connected mode. The read-only SonarQube MCP server is in scope only as a lookup aid for findings and rules.
- Investigating or fixing the current failing Automatic Analysis result on `main`.
- Custom quality gates or quality profile changes; the project keeps "Sonar way".
- Coverage from Storybook, Playwright component or end-to-end suites.
- Automatically deleting unmerged throwaway branches; the 30-day inactive-branch purge handles them.
- Tooling that changes issue or hotspot statuses.

## Further Notes

- The docs say issue statuses set on a short-lived branch are inherited by `main` when the merged code is analysed. They don't confirm the same for security hotspot reviews. A hotspot marked safe on a branch may need a second review on `main`.
- A local pass predicts a `main` pass only while `main` itself passes. Every Sonar way condition is either a count or a ratio, and combining two passing sets of code cannot drop below a ratio threshold. Blocking releases on the gate keeps `main` passing.
- A branch rewritten after its last scan, for example by amending or squashing, leaves an analysed commit that is not in `main`'s history. Such branches are not pruned by the build server and expire through the inactive-branch purge.
- The first scanner-based analysis of `main` sets the new-code baseline. New-code measures appear from the second analysis on.
- The owner must disable Automatic Analysis before the first scanner run; SonarQube Cloud rejects scanner analysis while it is enabled.
