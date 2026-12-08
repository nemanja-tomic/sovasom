# Optional MCP tools

These integrations are separate from application setup. The project configuration is in
[.codex/config.toml](../.codex/config.toml); use a trusted checkout and restart Codex after changing
configuration or launcher environment. See the
[Codex MCP reference](https://developers.openai.com/codex/mcp/).

## Prerequisites

Install the project Node version and Google Chrome stable. The process launching Codex needs
`node`/`npx` on PATH and network access for the first pinned-package download. No global MCP
installation is needed. The SonarQube server also needs Docker running and able to pull its pinned
image.

## Credentials

Browser tools need no service tokens. For GitHub/Postman, put your personal `GITHUB_PAT_TOKEN` and
`POSTMAN_API_KEY` in ignored `.env`. Add your `SONAR_TOKEN` there too so agents can run the
[Sonar check](reference/sonarqube-cloud.md#developer-setup). Then run:

```sh
uv run --frozen python scripts/configure-mcp.py
```

This was formerly named `onboard.py`. It reads only those three tokens, without shell expansion, and
updates one managed `.zshrc` block, preserving other settings. Missing/example tokens fail before
shell changes. Both files contain plaintext tokens and are restricted to owner read/write. Use a
fine-grained GitHub token restricted to the required repository/read permissions.

Open a new terminal before launching Codex CLI. `--env-file`, `--zshrc` and `ZDOTDIR` support
alternate paths. Desktop launches need their own launcher environment; the app's `.env` is not
automatically sourced. The committed GitHub server uses the hosted
[read-only endpoint](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md).

## Browser tools

Use the [disposable test stack](development.md#browser-and-integration-work). Playwright and Chrome
DevTools open separate visible browser profiles; sign in again when switching tools. Accept the
stack's localhost certificate or trust its local CA. Keep certificate validation enabled.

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

Behind such a proxy, override the server in your user-level `~/.codex/config.toml`. Copy the
`sonarqube` entry from [.codex/config.toml](../.codex/config.toml), mount the single root
certificate (a PEM file, for example `~/.certs/zscaler-root.pem`) and change the `sh -c` command
to import it into a copy of the Java trust store before starting the server:

```sh
cp "$JAVA_HOME/lib/security/cacerts" /tmp/cacerts && \
  keytool -importcert -noprompt -alias corporate -file /certs/root.pem \
    -keystore /tmp/cacerts -storepass changeit && exec docker-entrypoint
```

Add `-v "$HOME/.certs/zscaler-root.pem:/certs/root.pem:ro"`, `--entrypoint sh` and
`-e JAVA_TOOL_OPTIONS="-Djavax.net.ssl.trustStore=/tmp/cacerts -Djavax.net.ssl.trustStorePassword=changeit"`
to the `docker run` options and pass the script above to the image as `-c`.

## Check connections

```sh
codex mcp list
codex mcp get playwright
codex mcp get chrome_devtools
codex mcp get github
codex mcp get postman
codex mcp get sonarqube
```

These inspect configuration. Use `/mcp` in a new session, then exercise a browser navigation or
read-only service lookup, such as the project's quality gate status, to prove connectivity. Check launcher PATH, project trust, tokens and
cold-download startup timeouts when connection fails.

Exact package versions live in the committed configuration. Before updating them, verify upstream
stable releases and smoke-test startup/tool discovery.
