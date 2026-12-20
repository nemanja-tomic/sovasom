# 01: Claude Code support alongside Codex

Status: ready-for-human
Type: task
Blocked by: None (can start immediately)

Part of the [Claude Code support spec](../spec.md).

## What to build

Add `.mcp.json`, `.claude/settings.json` and a root `CLAUDE.md` as described in the spec. Extend `backend/tests/test_mcp_config.py` with a Codex/Claude parity check and apply the SonarQube rules to both configurations. Update `docs/mcp.md`, `scripts/configure-mcp.py` messages and `.gitignore`.

## Acceptance criteria

- [x] `.mcp.json` defines the same five servers as `.codex/config.toml`, with only `${VAR}` references for credentials
- [x] `backend/tests/test_mcp_config.py` fails when the two configurations drift, and passes now
- [x] `.claude/settings.json` allows `mcp__playwright__browser_click` and sets `MCP_TIMEOUT`
- [x] Root `CLAUDE.md` imports `AGENTS.md`
- [x] `docs/mcp.md` and `scripts/configure-mcp.py` cover both tools
- [x] All five servers connect with real tokens

## Comments

- Implementation is complete and uncommitted on `main`. Checks with Claude Code 2.1.348:
  - `claude mcp list` shows all five servers pending approval. Its only warnings are the three unset tokens. A verbatim copy of the SonarQube script raised "Leading or trailing whitespace in: args[1]", so `.mcp.json` stores it stripped.
  - A probe server confirmed that `${VAR:-}` expands to an empty string and that `MCP_TIMEOUT=120000` from `.claude/settings.json` reaches the server launch environment.
  - A fresh session sees the `.agents/skills/` skills, including `fastapi` once `.venv` exists, and loads `AGENTS.md` through `CLAUDE.md`.
  - `pytest -m repo_tooling`: 119 passed. The 220 application tests were not run because no application code changed. `ruff check` and `ruff format --check` pass. The installed uv 0.9.26 cannot fetch Python 3.15.2, so the checks ran with the pinned uv 0.13.9 through `uvx --from uv==0.13.9 uv ...`.
  - Drift checks: an optional-style reference for a required token, an extra `cwd` key and an `env` on the HTTP server each fail the parity test.
- `POSTMAN_API_KEY` was briefly made optional, then the developer added a key and asked for the change to be reverted. `scripts/configure-mcp.py`, its tests and `docs/mcp.md` again require all three tokens. `test_configure_mcp.py` and `test_mcp_config.py`: 25 passed. `ruff check` and `ruff format --check` pass.
- Connection test with the developer's tokens, run headless from `.mcp.json` through a throwaway profile written by `configure-mcp.py` (`~/.zshrc` untouched):
  - playwright, chrome_devtools, github and postman connected and listed their tools.
  - The github `get_me` call succeeded, so `GITHUB_PAT_TOKEN` works.
  - sonarqube first failed to start because Docker was not running. `SONAR_TOKEN` is valid: SonarQube Cloud's `/api/authentication/validate` returned valid, and the project's quality gate status was readable.
  - With Docker running and the pinned image pulled, all five servers connected. sonarqube listed 16 tools, and `get_project_quality_gate_status` for `nemanja-tomic_sovasom` returned `OK`.
  - After the developer added `POSTMAN_API_KEY`, postman connected with 42 tools and `getAuthenticatedUser` succeeded.
- The Sonar check was not run: the developer will run it manually on `main`. `scripts/sonar-check.py scan` refuses `main`, so that run needs a workaround.
- Remaining steps:
  1. Developer: replace the three token placeholders in `.env` (`GITHUB_PAT_TOKEN`, `POSTMAN_API_KEY`, `SONAR_TOKEN`).
  2. Developer: run `uv run --frozen python scripts/configure-mcp.py`.
  3. Agent: check that all five servers connect, approving them first, and record the result here.
  4. Developer: review the diff and run `uv run --frozen python scripts/check-public-config.py --staged` on the staged changes.
  5. Developer: commit, then run the Sonar check.
  6. Set `Status: done` on this ticket and the spec.
  7. Developer: push `main`.
