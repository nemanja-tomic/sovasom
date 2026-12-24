# Testing reference

Return to [development](../development.md#checks-before-finishing). Run commands from the repository
root unless a block changes directory. Install the development dependencies first.

For manual scenarios, smoke checks, and Playwright coverage, see the [application test plan](../test-plan.md).

## Suites and release policy

Run normal frontend/Ruff checks from [development](../development.md#checks-before-finishing). For
the complete synthetic bootstrap/backend/browser/restart sequence:

```sh
uv run --frozen python scripts/verify-stack.py
```

This builds an independently named Compose stack, uses synthetic credentials and private temporary
settings, tests real PostgreSQL interactions and browser flows, and removes only that stack's
containers/volumes. It needs Docker and the installed frontend dependencies/browser binaries.
PR/main verification covers backend and frontend checks. Full-stack E2E runs nightly at 02:37 UTC or
manually; it does not gate deployment. Run candidate E2E before release sign-off.

## Focused backend tests

For focused backend work, set `TEST_DATABASE_URL` to a disposable PostgreSQL server on which the
test user can create databases, then run `uv run --frozen pytest backend/tests/test_auth.py`. Each
test creates and drops a uniquely named database; it never resets the configured database. Tests
that use the `office` fixture clone a template database that runs `office-setup` once per test
process; tests that use only `database_url` get an empty database. Run all backend tests in
parallel with `uv run --frozen pytest --numprocesses=auto`, which is how
`scripts/sonar-check.py` runs them.

## Storybook and visual baselines

Component Playwright specs (`*.spec.ts`) sit beside the feature component they cover, and their
baselines live in a `__screenshots__/<project>/` folder next to each spec. The generic all-stories
spec and its baselines live in `frontend/src/visual/`. End-to-end specs stay in `frontend/tests/e2e`.

Visual baselines use the pinned Linux browser image to keep fonts/rendering consistent with CI:

```sh
docker run --rm --ipc=host -e STORYBOOK_STATIC=1 -e CI=1 \
  -v "$PWD:/work" -w /work/frontend \
  mcr.microsoft.com/playwright:v1.65.1-noble \
  node node_modules/@playwright/test/cli.js test --config playwright.components.config.ts
```

Use `--grep @visual --update-snapshots` only for deliberate visual changes, and inspect every
changed image before committing. Snapshot updates are blocked outside Linux, and non-Linux runs
cannot create missing baselines; use the container command above to keep the shared snapshots
consistent with CI. Component interactions also run from `frontend/` with `npm run test:storybook`.
Every production component has stories, including pending, rejected, offline and access-loss states.
Pre-commit blocks on frontend Prettier/ESLint/project type checking, backend Ruff lint and format
checks, and the ty type check.

## Interactive and focused verification

The verification harness also supports a persistent disposable stack for MCP/browser work:

```sh
uv run --frozen python scripts/verify-stack.py start
uv run --frozen python scripts/verify-stack.py run --state REPLACE_WITH_STATE_DIRECTORY --suite e2e --project chromium --grep 'maintained menus'
uv run --frozen python scripts/verify-stack.py run --state REPLACE_WITH_STATE_DIRECTORY --suite backend --backend-test backend/tests/test_menus.py
uv run --frozen python scripts/verify-stack.py stop --state REPLACE_WITH_STATE_DIRECTORY
```

Replace `REPLACE_WITH_STATE_DIRECTORY` with the printed private state path. `browser-account.json`
contains synthetic administrator/menu-maintainer credentials, separate from automated
session-mutation accounts. `run` retains the stack; `stop` removes its containers/volumes while
keeping local evidence.

With no subcommand, all suites and restart phases run and clean up automatically. `--keep-running`
retains a new stack even on failure. `--suite backend` and repeatable `--backend-test` select pytest
cases; `--suite e2e`, `--project` and `--grep` select browser workflows. Filtered browser runs omit
restart phases.

For one failing browser workflow, capture process launch/crash output and traces before broadening
the run:

```sh
uv run --frozen python scripts/verify-stack.py run --state REPLACE_WITH_STATE_DIRECTORY --suite e2e --project chromium --grep 'maintained menus.*denied writes' --diagnostic
```

Diagnostic mode requires a browser project and test expression. It disables retries, uses one
worker, records traces even on success, and captures `DEBUG=pw:browser` output in
`diagnostics/<run-id>/browser.log`. Adjacent `artifacts.json` records exit code and report paths.
Narrow the expression if it matches several cases.

Runs keep separate `frontend/test-results/<suite>/<run-id>/` and
`frontend/playwright-report/<suite>/<run-id>/` paths so concurrent suites preserve each other's
artifacts. `PLAYWRIGHT_RUN_ID` can choose a distinct ID per concurrent suite invocation. Saved
baselines keep their checked-in locations. Artifacts accumulate locally until removed; diagnostics
remain ignored synthetic evidence.
