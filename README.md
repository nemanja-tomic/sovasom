# Out & About

A private office home for coffee and bakery trips. It supports runtime office setup, sign-in, persistent sessions, administrator-created colleagues, separate administrator/menu-maintainer permissions, and a shared active run for office orders.

The modular FastAPI application lives in `backend/office`, with SQLAlchemy and schema-only Alembic migrations. `frontend/src/design-system` owns Postcard Club tokens and accessible primitives; React 19/Vite builds the SPA. Caddy serves the build and the same-origin `/api` proxy. PostgreSQL has persistent storage and no published port. The worker uses the backend image and PostgreSQL-backed due work for run closing and restart recovery.

## Onboarding

**Start with the [onboarding checklists](docs/onboarding-checklists.md).**
They guide new developers through personal setup and operators through shared
environment setup, linking to the detailed commands below and in the infrastructure
guides. Use the checklist to choose your path and track progress privately.

## Start locally

Start Docker Desktop (or Docker Engine with Compose on Linux), then from the repository root:

```sh
cp .env.example .env
chmod 600 .env
```

Edit `.env` and set `DATABASE_PASSWORD`, `INITIAL_EMAIL`, `INITIAL_DISPLAY_NAME` and `INITIAL_PASSWORD` (12–1024 characters). The example already supplies local HTTPS addresses and ports. Use single quotes around literal passwords, especially values containing `$`, `#`, spaces or URL punctuation; the backend constructs and escapes the database connection URL automatically. Do not use shell variable substitutions inside `.env` values. Existing exported environment variables override file values.

Run one preparation command:

```sh
uv run --frozen python scripts/setup.py
```

Open **https://localhost:8443**, accept Caddy's local development certificate (or trust its local CA), and sign in with your initial credentials. Node and Python run inside the application images; the host setup command needs uv and Docker. Install pinned development tools from `.tool-versions` / `.nvmrc` when working on source. Dependency versions and verification sources are recorded in [version sources](docs/dependency-versions.md).

Setup reads `.env` automatically, builds the images, starts PostgreSQL, applies migrations, and atomically creates the initial account, membership, administrator and menu-maintainer grants. After initialization succeeds, it removes the three `INITIAL_*` entries from `.env`, retains runtime configuration, and starts the application. Failed initialization keeps those entries for retry. Reruns leave existing credentials and permissions unchanged, even if new initial values are supplied. Bootstrap is not a recovery/reset command; explicit recovery is delivered by ticket 03.

Later, from the repository root:

```sh
docker compose stop
docker compose up -d
```

Data and Caddy keys persist across restarts and `docker compose down`. Keep volumes when stopping an office installation.

## Deploy with .env

All environments use the same `.env` format. For deployment set `SITE_ADDRESS` to the public hostname, `PUBLIC_ORIGIN` to its HTTPS origin, `HTTP_PORT=80` and `HTTPS_PORT=443`. Caddy manages public certificates when the hostname resolves to the host and inbound 80/443 are reachable. Keep the environment file private, outside source control, and retain a recoverable copy in your password manager. Environment values are accessible to the host's Docker administrators; the file is never included in images or frontend builds.

You can keep the deployment file outside the checkout:

```sh
uv run --frozen python scripts/setup.py --env-file /absolute/private/path/.env.production
docker compose --env-file /absolute/private/path/.env.production up -d
```

Setup restricts the selected file to mode `0600`. Compose explicitly passes the database password only to PostgreSQL and FastAPI. Bootstrap values are sent to the short-lived initializer on stdin and never stored in container configuration. Caddy receives only its hostname. PostgreSQL has no published port.

Existing installations using the old secret-file layout should copy their **existing database password** into `DATABASE_PASSWORD` in the environment file before recreating containers. Changing this value alone does not rotate an initialized PostgreSQL role's password. Reuse the same Compose project name and volumes to retain the database. Backups and controlled upgrades remain part of the later operational tickets.

AWS storage, Terraform bootstrap, GitHub OIDC, DNS and independent operator recovery
are documented in [the infrastructure runbook](infra/README.md). The retained
foundation and disposable application use separate states; application teardown
preserves backup storage and Terraform state history.

## Add colleagues and assign permissions

Administrators use **Colleagues and permissions** on the office home to add a display name and unique login email. Confirm the colleague’s identity outside the app and privately hand over the generated temporary password before dismissing it. It is shown once, expires after 24 hours, and cannot be retrieved. The colleague signs in, chooses a personal password of at least 12 characters, then signs in again; office access stays blocked until setup succeeds. Expired credentials direct the colleague to an administrator; credential recovery is delivered by ticket 03.

The administrator and menu-maintainer checkboxes grant separate responsibilities. Administrators have equal authority; the final administrator cannot be demoted, including by concurrent changes. Each permission change preserves the other grant. Only administrators can read the colleague management list and colleagues’ login emails.

## Codex MCP setup

For the optional developer integrations, fill in `GITHUB_PAT_TOKEN` and `POSTMAN_API_KEY` in your private `.env`, then run:

```sh
uv run --frozen python scripts/onboard.py
```

This installs the two exports in one managed block in your `.zshrc`. Rerunning updates that block without duplicating it. Open a new terminal before launching Codex CLI. Application setup remains the separate command above. See [MCP setup](docs/mcp.md) for details.

## Verify changes

```sh
uv run --frozen ruff check
cd frontend
npm run format:check
npm run lint
npm run check-types
npm test
npm run build-storybook
npx playwright install chromium firefox webkit
npm run test:storybook
cd ..
uv run --frozen python scripts/verify-stack.py
```

The last command builds an independently named Compose stack, uses only synthetic credentials and a private temporary `.env` file, runs backend units/integration against new PostgreSQL databases, and runs UI flows in desktop Chromium/Firefox/WebKit and a 390px phone viewport. It verifies changed bootstrap reruns, cookie protection, authorization, CSRF denial, persisted login after reload, expired/revoked sessions, sign-out and persistence through database/application restart. Cleanup removes only that test project's containers and volumes. Direct session mutations in Playwright are gated by this isolated harness; production exposes no test endpoints. CI runs the same commands on Linux with frozen lockfiles. Pull requests run verification; pushes to main run verification once within the release workflow, followed by image publishing and deployment. Full-stack end-to-end tests run separately each night at 02:37 UTC on main, or manually through the end-to-end workflow, and do not gate releases.

For focused backend work, set `TEST_DATABASE_URL` to a disposable PostgreSQL server on which the test user can create databases, then run `uv run --frozen pytest backend/tests/test_auth.py`. Each test creates and drops a uniquely named database; it never resets the configured database. Run all backend tests with `uv run --frozen pytest`.

Visual baselines use the pinned Linux browser image to keep fonts/rendering consistent with CI:

```sh
docker run --rm --ipc=host -e STORYBOOK_STATIC=1 -e CI=1 \
  -v "$PWD:/work" -w /work/frontend \
  mcr.microsoft.com/playwright:v1.65.1-noble \
  node node_modules/@playwright/test/cli.js test --config playwright.components.config.ts
```

Use `--grep @visual --update-snapshots` only for deliberate visual changes, and inspect every changed image before committing. Snapshot updates are blocked outside Linux, and non-Linux runs cannot create missing baselines; use the container command above to keep the shared snapshots consistent with CI. Component interaction tests also run locally with `npm run test:storybook`. Every production component has stories, including pending, rejected, offline and access-loss states. Pre-commit blocks on frontend Prettier/ESLint/project type checking and backend Ruff.

### Interactive and focused verification

The verification harness also supports a persistent disposable stack for MCP/browser work:

```sh
uv run --frozen python scripts/verify-stack.py start
uv run --frozen python scripts/verify-stack.py run --state <printed-state-directory> --suite e2e --project chromium --grep 'maintained menus'
uv run --frozen python scripts/verify-stack.py run --state <printed-state-directory> --suite backend --backend-test backend/tests/test_menus.py
uv run --frozen python scripts/verify-stack.py stop --state <printed-state-directory>
```

`start` prints an ignored private state directory under `.scratch/private/verification/` and a `browser-account.json` file containing the local URL and synthetic MCP credentials. This browser account has administrator and menu-maintainer grants and a personal password. It is separate from the bootstrap account used by automated session-expiry/revocation tests. Accept the disposable stack's localhost certificate in the MCP browser. Run commands reuse that stack and leave it running until `stop` succeeds. Stop removes only its containers and volumes, marks its state stopped, and preserves local evidence files.

With no subcommand, the harness still runs full bootstrap, backend, browser and restart verification and cleans up automatically. Add `--keep-running` to retain a newly created stack on success or failure. `--suite backend` and repeatable `--backend-test` select pytest files/node IDs. `--suite e2e`, `--project` and `--grep` select browser workflows; a filtered browser run omits the separate restart phases. Use the unfiltered default for full restart verification.

For one failing browser workflow, capture process launch/crash output and traces before broadening the run:

```sh
uv run --frozen python scripts/verify-stack.py run --state <printed-state-directory> --suite e2e --project firefox --grep 'maintained menus.*denied writes' --diagnostic
```

Diagnostic mode requires both a browser project and a test-name expression. It runs one worker without retries, tees stdout/stderr with `DEBUG=pw:browser` into the state's `diagnostics/<run-id>/browser.log`, and records traces even on success. The adjacent `artifacts.json` records the exit code and results/report locations, including on test failure. A diagnostic expression can match several cases within the selected project; narrow it to the workflow under investigation. Diagnostics contain only synthetic test activity and remain ignored locally.

Every Playwright invocation uses separate `frontend/test-results/<suite>/<run-id>/` and `frontend/playwright-report/<suite>/<run-id>/` directories. Component and E2E runs can execute concurrently without removing each other's traces or reports. `PLAYWRIGHT_RUN_ID` can supply a stable identifier for an orchestration tool; use a different ID for each concurrent invocation of the same suite. Saved baseline images remain in their existing checked-in locations. GitHub's E2E artifact upload includes these nested output directories. Old run artifacts accumulate until explicitly removed locally.

Existing-database migrations must use the verified off-host backup controller.
See [backup and recovery](docs/backup-recovery.md) for setup, manual retry,
freshness checks, the migration gate and isolated restore instructions.

Production delivery and pending host acceptance: [Mac mini releases and recovery](docs/mac-mini-deployment.md).

### Recover a locked-out sole administrator

Account holders can edit their display name and change their password in **Your
profile**. Password changes sign out every device. For forgotten passwords or
login-email corrections, ask an office administrator to confirm identity outside
the app and use **Reset credentials** in Colleagues. Email is a login identifier;
it does not establish mailbox verification. Resets preserve account identity and
history, revoke all sessions and issue a once-shown temporary password expiring
in 24 hours. The holder must replace it before entering the office.

If the sole active administrator is locked out, a trusted operator with database
access can run the separately named command from the configured backend runtime:

```sh
uv run --frozen python -m office.recover_administrator --email admin@example.com
```

Set `PYTHONPATH=backend` when running from a source checkout. The command requires
an initialized installation and the existing sole active administrator's email;
it cannot create an administrator or grant permissions. Confirm identity outside
the app, privately hand over its once-shown temporary password, and keep its output
out of logs, tickets and source control. It revokes all existing sessions and
requires personal-password replacement within 24 hours. If multiple administrators
remain, use another administrator's in-app reset. Bootstrap remains a no-op after
initialization and cannot reset credentials.
