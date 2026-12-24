# Project

An application for office colleagues to coordinate coffee and bakery runs, submit requests, and collect purchases using a shared shopping list. The monorepo contains a FastAPI backend and a React single-page frontend built with Vite.

## Scoped guidance

Paths in these instructions are relative to the repository root unless stated otherwise.

- Before exploring or changing frontend code, dependencies, or tooling, read `frontend/AGENTS.md`. This includes frontend-related configuration outside `frontend/`.
- Before exploring or changing backend code, dependencies, or Python tooling, read `backend/AGENTS.md`. This includes root-level `.python-version`, `pyproject.toml`, `uv.lock`, and Python scripts outside `backend/`.
- For work spanning both projects, including shared CI and pre-commit configuration, read both files. Their guidance supplements this file.

## Agent skills

### Terraform

- Use `terraform-style-guide` (`.agents/skills/terraform-style-guide/SKILL.md`) when writing or reviewing Terraform configurations.
- Use `terraform-test` (`.agents/skills/terraform-test/SKILL.md`) when writing, running, or troubleshooting Terraform tests.

### Documentation reviews

Use `writing-guidelines` (`.agents/skills/writing-guidelines/SKILL.md`) when reviewing documentation or prose.

### Issue tracker

Track specs and issues as local Markdown under `.scratch/<feature-slug>/`. Before creating, reading, or updating tracked work, read `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage roles as issue statuses. Before triaging or changing a triage status, read `docs/agents/triage-labels.md`.

### Domain docs

Use a single shared domain context across the monorepo. Before exploring or changing the project, read `docs/agents/domain.md` for glossary and ADR rules.

## Application stack

- Backend: FastAPI with SQLAlchemy as the ORM and Alembic for database migrations.
- Frontend: React single-page application built with Vite.
- Database: PostgreSQL running in a Docker container.

## Commit checks

- Keep the pre-commit hook enforcing the frontend formatting, linting, and type checks and the backend Ruff lint and format checks, and the ty type check, specified in the scoped guidance. Any failure must block the commit.
- Prettier and ESLint may target staged frontend files; `check-types` must check the frontend project.

## Branching strategy

This repository uses trunk-based development with short-lived spec branches.

1. Work each ticket on a local branch named after the spec's feature slug (`.scratch/<feature-slug>/`). Use one branch per ticket: create it for the ticket, then merge and delete it before starting the next ticket of the same spec, which recreates the branch.
2. Pass the Sonar check (below) before setting `Status: done`.
3. Merge the branch into `main` locally.
4. Run `uv run --frozen python scripts/sonar-check.py cleanup` to delete the merged local branch.
5. Push `main`. Pushes to `main` trigger releases.

Urgent fixes follow the same flow, using the slug of the spec they fix.

## Sonar check

- Before setting a ticket to `Status: done`, run `uv run --frozen python scripts/sonar-check.py scan` on the spec branch. The ticket is done only when it exits 0. If the gate fails, keep fixing and rerun.
- Run `scan` in the background, piping its output through `tee` to a `*.log` file in the repository (Git ignores it), and report progress from that log.
- If the check cannot run (missing `SONAR_TOKEN`, network failure or SonarQube Cloud outage), stop and ask the developer. Do not skip it or retry in a loop.
- When a Sonar check fails, use the `sonarqube` MCP server to look up the spec branch's findings, rule details and coverage gaps. Always pass `projectKey` `nemanja-tomic_sovasom` and the spec branch name as `branch`, because the server does not apply its fixed project to every tool. Only `scan` decides whether a ticket can be done.
- Never change issue or hotspot statuses. Never add `NOSONAR` without the developer's explicit approval for that specific line.
- If a finding looks like a false positive, stop and explain it to the developer, who decides in SonarQube Cloud.
- Setup and refusal meanings are in `docs/reference/sonarqube-cloud.md`.

## Public repository configuration

- Treat every tracked file and commit as public. Use `REPLACE_WITH_*` placeholders
  for deployment-specific strings in Terraform example inputs, including account
  and hosted-zone IDs, bucket names, resource prefixes, hostnames, public IPs,
  local profile names and GitHub OIDC subjects. Synthetic tests use reserved
  example domains/IPs and fictional identifiers.
- Keep actual operator configuration and verification evidence in ignored local
  files or an explicitly requested private destination. Apply this rule to docs,
  issue comments, fixtures, logs and generated artifacts as well as example files.
- Before committing, inspect the complete staged diff for deployment metadata
  and run `uv run --frozen python scripts/check-public-config.py --staged`.
  Commit only after every public example passes and deployment values are absent
  from the staged changes. A value being non-secret does not make it suitable for
  inclusion in a reusable public example.

## Versions and dependencies

- Use the latest stable Python release and the latest stable versions of tools and dependencies when setting up the projects or adding or upgrading dependencies. Verify current releases against official sources at that time.
- Update manifests and lockfiles together, and use frozen lockfile installs in CI. Project-specific pinning requirements are in the scoped guidance.
- Pin development tools alongside other development dependencies; record exact versions for tools installed outside the project manifests in checked-in tool configuration.

## Testing

- Always run the relevant tests before completing a piece of work. Fix failures caused by the changes and report the checks run, their results, and any checks that could not run with the reason.
- Update tests alongside behavior changes. Project-specific test and component story requirements are in the scoped guidance.
- Cover all user-facing workflows end-to-end with Playwright, exercising the frontend, backend, and database together. Maintain these tests alongside workflow changes; the build server runs end-to-end and other long-running tests, so local completion does not require running those suites.

## Browser verification

- After changing user-facing behavior, exercise the affected workflows in the running local application with Playwright MCP. When investigating a UI bug, attempt browser reproduction before changing code and repeat the scenario after the fix.
- Use Chrome DevTools MCP when console, network, or performance inspection helps explain a failure. Each browser tool uses its own visible, isolated browser; reproduce the scenario in the browser being inspected.
- Use a dedicated local test account and synthetic data. Preserve existing personal data and exercise destructive workflows only on disposable test data. Start a separate local stack if the current installation cannot provide that isolation.
- Report the workflows exercised, results, and any verification blocked by unavailable tools, credentials, or runtime dependencies. Documentation-only and CI-only changes require their relevant checks instead of browser verification.
- For MCP setup, credentials, or connection troubleshooting, read `docs/mcp.md`.
