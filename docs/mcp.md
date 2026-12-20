# Optional MCP tools

These integrations are separate from application setup. Codex and Claude Code define the same
servers, each in its own project configuration:

- Codex: [.codex/config.toml](../.codex/config.toml). Use a trusted checkout. See the
  [Codex MCP reference](https://developers.openai.com/codex/mcp/).
- Claude Code: [.mcp.json](../.mcp.json), with the startup timeout and tool approvals in
  [.claude/settings.json](../.claude/settings.json). See the
  [Claude Code MCP reference](https://code.claude.com/docs/en/mcp).

Change the Codex and Claude Code configurations together; `backend/tests/test_mcp_config.py` fails
when they drift. Restart the agent after changing configuration or launcher environment.

## Prerequisites

Install the project Node version and Google Chrome stable. The process launching the agent needs
`node`/`npx` on PATH and network access for the first pinned-package download. No global MCP
installation is needed. The SonarQube server also needs Docker running and able to pull its pinned
image.

## Credentials

Browser tools need no service tokens. For GitHub/Postman, put your personal `GITHUB_PAT_TOKEN` and
`POSTMAN_API_KEY` in ignored `.env`. Add your `SONAR_TOKEN` there too so agents can run the
[Sonar check](reference/sonarqube-cloud.md#developer-setup).

On native Windows, run from the repository root in PowerShell:

```powershell
uv run --frozen python scripts/configure-mcp.py --windows
```

The script saves the tokens as Windows user environment variables. Windows stores these values in
plaintext under your user account. Fully quit and relaunch Codex Desktop, or start Codex CLI or
Claude Code from a new terminal. If your launcher still has the old environment, sign out of Windows
and back in.

For zsh, run:

```sh
uv run --frozen python scripts/configure-mcp.py
```

This was formerly named `onboard.py`. It reads only those three tokens, without shell expansion, and
updates one managed `.zshrc` block, preserving other settings. Missing/example tokens fail before
shell changes. Both files contain plaintext tokens and are restricted to owner read/write. Use a
fine-grained GitHub token restricted to the required repository/read permissions.

Open a new terminal before launching Codex CLI or Claude Code. `--env-file`, `--zshrc` and
`ZDOTDIR` support alternate paths. Desktop launches need their own launcher environment; the app's
`.env` is not automatically sourced. The committed GitHub server uses the hosted
[read-only endpoint](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md).

## Browser tools

Use the [disposable test stack](development.md#browser-and-integration-work). Playwright and Chrome
DevTools open separate visible browser profiles; sign in again when switching tools. Trust the
[local CA](development.md#trusted-local-https) once, and new disposable stacks open in both browsers
without a certificate warning. Keep certificate validation enabled.

## Postman

Use Postman only when requested, with a dedicated coffee-app workspace. Its server works with hosted
collections/environments, not the desktop app. Shared writes require explicit instruction; setup
creates no workspace or collection. See
[Postman's local server setup](https://learning.postman.com/docs/reference/postman-api/postman-mcp-server/postman-mcp-local-server/).

## SonarQube

The `sonarqube` server runs the official `sonarsource/sonarqube-mcp` image, pinned to an exact tag,
over stdio. It is fixed to this project's SonarQube Cloud organization and project key, so tools
need no project arguments. It reuses the `SONAR_TOKEN` of the
[Sonar check](reference/sonarqube-cloud.md#developer-setup); the launcher maps it to the variable
the image expects, and the token never appears in a container argument.

The server runs read-only with the `issues`, `rules`, `quality-gates`, `security-hotspots`,
`measures`, `coverage` and `duplications` toolsets, plus the always-on project lookups. It cannot
change issue or hotspot statuses and does not analyze code. Use it to look up findings, rule
details and coverage gaps; only `scan` decides whether a ticket is done. If a lookup fails with a
certificate error, a TLS-inspecting proxy is intercepting the container's traffic; the container
needs that proxy's root certificate. Some tools still require a `projectKey` argument; the agent instructions
in [AGENTS.md](../AGENTS.md) tell agents to always pass `nemanja-tomic_sovasom`.

Behind such a proxy, export `SONARQUBE_CA_CERT` with the path of the proxy's single root
certificate (a PEM file, for example `~/.certs/zscaler-root.pem`) in your shell profile and open a
new terminal. The launcher then mounts that file and imports it into a copy of the container's Java
trust store before starting the server. Without the variable the server starts unchanged.

## Claude Code

Claude Code asks once per checkout before starting the servers in `.mcp.json`. Approve them in the
first interactive `claude` session, and run `claude mcp reset-project-choices` to choose again.
Credentials are `${VAR}` references expanded from the launcher environment; Claude Code does not
read `.env`. Project settings set `MCP_TIMEOUT` to 120 seconds for cold package and image downloads.
As in Codex, Playwright's `browser_click` runs without a prompt. Personal overrides go in ignored
`.claude/settings.local.json`.

## Check connections

Codex:

```sh
codex mcp list
codex mcp get playwright
codex mcp get chrome_devtools
codex mcp get github
codex mcp get postman
codex mcp get sonarqube
```

Claude Code:

```sh
claude mcp list
claude mcp get playwright
claude mcp get chrome_devtools
claude mcp get github
claude mcp get postman
claude mcp get sonarqube
```

`codex mcp` inspects configuration. `claude mcp list` also starts approved servers, reports each
one's health and warns about missing environment variables. To prove connectivity, use `/mcp` in a
new session of either agent. Then exercise a browser navigation or a read-only service lookup, such
as the project's quality gate status. When a connection fails, check launcher PATH, project trust
or approval, tokens and cold-download startup timeouts.

Exact package versions live in both committed configurations. Before updating them, verify upstream
stable releases and smoke-test startup/tool discovery.
