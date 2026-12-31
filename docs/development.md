# Development

Start here to change or debug the application. Production AWS access is optional and only needed for
infrastructure work. Commands run from the repository root unless shown otherwise.

## Prepare your checkout

Clone using your own GitHub identity. Install Docker with Compose and uv using the versions in
[.tool-versions](../.tool-versions). For source work, install the Node version in
[.nvmrc](../.nvmrc); uv selects Python from [.python-version](../.python-version). Then install the
locked development dependencies and browser binaries:

```sh
uv sync --frozen
cd frontend
npm ci
npx playwright install chromium
cd ..
```

`npm ci` installs the repository's pre-commit hook. If you installed dependencies with lifecycle
scripts disabled, run `npm --prefix frontend run prepare` from the repository root to enable it.
Use `git config --get core.hooksPath` to verify that it prints `.husky/_`. The hook blocks commits
on public configuration checks, frontend formatting, lint and type checks, and backend Ruff. See
[toolchain notes](dependency-versions.md) for version provenance. On networks with TLS inspection,
apply the optional
[corporate CA setup](../infra/local-setup/README.md#2-save-corporate-certificates-in-zsh-when-required).
[MCP setup](mcp.md) is optional and separate from application setup.

## Run a personal local installation

Follow the [README quick start](../README.md#start-locally). Use single quotes around literal `.env`
passwords, including values containing `$`, `#`, spaces or URL punctuation. Values are read without
shell substitutions; exported environment variables take precedence.

Setup builds backend/web/worker, starts PostgreSQL, migrates and initializes the office. Successful
initialization removes `INITIAL_*` from `.env`; a failure retains them for retry. The initializer
never resets an existing account. The setup controller refuses an existing or unknown database
without its internal backup gate; do not use that flag as a manual bypass. Use the disposable stack
below when testing schema changes. Production upgrades use
[releases](deployment.md#routine-releases).

For ordinary restarts, and source changes that need no new migration:

```sh
docker compose stop
docker compose up -d
# After source changes, rebuild and recreate the application services.
docker compose up -d --build backend web worker
```

The images contain the application source/build; editing the checkout does not hot-reload this
Compose installation. Data and Caddy keys survive `stop` and `down`; do not delete volumes
containing data you need. Local HTTPS uses Caddy's development CA unless you
[trust a local CA](#trusted-local-https).

### Trusted local HTTPS

On macOS or WSL2 (see [WSL2](#wsl2)), run once:

```sh
uv run --frozen python scripts/local-tls.py install
docker compose up -d web
```

The command creates a development CA (5 years) in `~/Library/Application Support/office-local-tls`,
readable only by you. The CA is restricted by name constraints to `localhost`, `127.0.0.1` and
`::1`. It is trusted in your login keychain for your user only, so no administrator password is
needed (macOS asks for your login password). It then issues a `localhost` certificate (365 days,
renewed when missing or within 30 days of expiry) and writes `TLS_CONFIGURATION` and
`LOCAL_TLS_CERT_DIR` to `.env`. Only the certificate and its key are mounted into Caddy. Run
`install` again to renew; it never re-runs setup. Once trusted, Chrome and Safari open
`https://localhost:8443` without a warning.

Check the current state with `uv run --frozen python scripts/local-tls.py status`. It reports
whether the CA exists, whether your login keychain trusts it, and when the CA and the `localhost`
certificate expire. It succeeds when no CA exists and changes nothing.

To revert, run `uv run --frozen python scripts/local-tls.py uninstall`, then
`docker compose up -d web`. It removes only this CA's trust entry from your login keychain, deletes
the CA, its key and the `localhost` certificate, and removes the TLS settings from `.env`. Stacks
then serve Caddy's internal certificate again. Running it when nothing is installed succeeds
without changes.

If trusting fails or you decline the confirmation, `install` exits non-zero, removes any CA files
it just created and leaves the TLS settings unset, so stacks keep Caddy's internal certificate.
`uninstall` exits non-zero and keeps the files when removing the trust entry fails, so you can
retry it.

Once a trusted CA exists, `scripts/setup.py` and `scripts/verify-stack.py` run
`scripts/local-tls.py configure`. It reissues the `localhost` certificate when needed and writes
the same settings into each new stack's `.env`, so disposable stacks are trusted automatically.
It never creates the CA or changes trust, and without a trusted CA (as on the build server) it
unsets `TLS_CONFIGURATION` and `LOCAL_TLS_CERT_DIR`.

Set `LOCAL_TLS_DATA_DIR` to store the CA and certificate somewhere other than the default data
directory, for example for an isolated test run.

#### WSL2

Inside WSL2 the same `install`, `status` and `uninstall` commands trust the CA in your Windows
user's root certificate store, which Chrome and Edge on Windows use. WSL2 is detected from the
`WSL_DISTRO_NAME` or `WSL_INTEROP` environment variable. The CA and its key stay in your Linux
home (`~/.local/share/office-local-tls`) with owner-only permissions; only the public CA
certificate is passed to Windows.

`install` runs `certutil.exe -user -addstore Root <Windows path>`, where `wslpath` converts the
path. The `-user` store needs no administrator password, and the machine store is never used.
Windows shows a security warning dialog asking you to confirm the new root certificate; choose
**Yes**. `status` checks the store with `certutil.exe -user -verifystore Root <SHA-1 hash>` and
`uninstall` removes only this CA with `certutil.exe -user -delstore Root <SHA-1 hash>`.

If WSL interop is unavailable, or you decline the dialog, the command prints the `certutil.exe
-user` command to run in a Windows terminal, changes no files and exits non-zero; this includes
`status` and `uninstall` when no CA exists. For `install`, the printed command uses the Windows
path of `ca.pem` from `wslpath -w` when available; otherwise copy `ca.pem` from the data
directory to a Windows folder and run `certutil.exe -user -addstore Root <path to the copy>`. Stacks keep Caddy's internal certificate
until trust succeeds.

Native Linux is not supported yet: `install` exits non-zero. If trust is blocked, for example by
device management, `install` exits non-zero and stacks keep Caddy's internal certificate, where
you accept the warning in each browser.

## Find the code

| Location                        | Responsibility                                        |
| ------------------------------- | ----------------------------------------------------- |
| `backend/office/`               | FastAPI modules, domain rules, SQLAlchemy persistence |
| `backend/migrations/`           | Schema-only Alembic migrations                        |
| `backend/office/worker_loop.py` | Worker loop: closes due runs and delivers pushes      |
| `frontend/src/`                 | React screens and workflows                           |
| `frontend/src/design-system/`   | Shared tokens and accessible primitives               |
| `frontend/tests/e2e/`           | Full-stack browser workflows                          |

Use the shared [glossary](../GLOSSARY.md). Reuse design-system components and keep component
stories, tests and relevant visual states alongside behavior changes. Caddy serves the SPA and
same-origin `/api`; PostgreSQL has no published host port.

## Checks before finishing

Run checks appropriate to your changes. Frontend work requires all frontend checks below plus
affected Storybook interactions and visual checks; backend work needs the Ruff lint and format
checks, the ty type check and relevant units/integration tests; see the
[backend tooling reference](reference/backend/tooling.md). The
[backend runtime reference](reference/backend/runtime.md) covers the installed package, command
scripts, boot path, runtime builder and lifespan. The
[backend logging reference](reference/backend/logging.md) covers the log format, request IDs and
the privacy rule. The [backend worker reference](reference/backend/worker.md) covers the worker
loop, its backoff and its healthcheck. The
[backend database reference](reference/backend/database.md) covers model registration, the
model/migration drift test and when a request's changes are saved. The
[backend runs reference](reference/backend/runs.md) covers the actions on a run, how a run closes at
its deadline and the end time in the history. The [backend errors reference](reference/backend/errors.md) covers
error responses, their codes and how to add an error. The
[backend access reference](reference/backend/access.md) covers who may use the office and how a route
checks it. Full-stack and other long-running suites also run on the build server.

```sh
uv run --frozen ruff check
uv run --frozen ruff format --check
uv run --frozen ty check
cd frontend
npm run format:check
npm run lint
npm run check-types
npm test
npm run build-storybook
npm run test:storybook
cd ..
```

Use the [testing reference](reference/testing.md) for Linux visual baselines, focused backend tests,
full-stack runs and browser diagnostics. Review changed baseline images before accepting them.
Documentation-only work needs link, command-reference and public-example checks rather than browser
verification.

Before finishing a ticket, pass the Sonar check on your spec branch with
`uv run --frozen python scripts/sonar-check.py scan`. The build server also scans `main`, and a
failing quality gate blocks publishing. See the
[SonarQube Cloud reference](reference/sonarqube-cloud.md) for setup, the `scan` and `cleanup`
commands, and what each refusal means.

PR verification and main's release verification run backend/PostgreSQL and frontend checks,
including Storybook and visuals. Full-stack E2E is separate nightly/manual coverage and **does not
gate deployment**. This repository uses trunk-based development; release fixes go directly to
`main`, whose pushes trigger releases.

## Browser and integration work

Use a disposable synthetic installation instead of personal or production data:

```sh
uv run --frozen python scripts/verify-stack.py start
```

It prints a private state directory and `browser-account.json` with the local URL and synthetic
administrator/menu-maintainer credentials. Open that URL in Playwright MCP (it shows no warning once the
[local CA is trusted](#trusted-local-https)), and exercise the changed workflow. For console/network investigation, reproduce in
Chrome DevTools MCP's separate browser.

Use the printed directory in place of `REPLACE_WITH_STATE_DIRECTORY`:

```sh
uv run --frozen python scripts/verify-stack.py run --state REPLACE_WITH_STATE_DIRECTORY --suite backend --backend-test backend/tests/test_menus.py
uv run --frozen python scripts/verify-stack.py run --state REPLACE_WITH_STATE_DIRECTORY --suite e2e --project chromium --grep 'maintained menus'
uv run --frozen python scripts/verify-stack.py stop --state REPLACE_WITH_STATE_DIRECTORY
```

`run` leaves the stack running; `stop` removes only its containers/volumes and preserves ignored
evidence. With no subcommand the harness runs the complete suite and cleans up automatically. See
[diagnostics and retained stacks](reference/testing.md#interactive-and-focused-verification) for
additional options.

## Infrastructure contributions

Use [operator workstation setup](../infra/local-setup/README.md) only if you need AWS access. Join
existing remote state; bootstrap is a separate, once-per-environment operator action.
Credential-free infrastructure checks are in the
[infrastructure reference](../infra/README.md#local-verification).
