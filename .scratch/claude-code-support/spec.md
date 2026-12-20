# Claude Code support

Status: ready-for-human

## Problem Statement

The repository was set up for Codex. Claude Code reads the root `AGENTS.md` natively (when no `CLAUDE.md` exists) and already discovers the skills in `.agents/skills/`, but it never reads `.codex/config.toml`, so it sees none of the five project MCP servers that `AGENTS.md` relies on for browser verification and the Sonar check. Its native `AGENTS.md` loading also stops silently as soon as a developer adds a personal `CLAUDE.local.md`. `docs/mcp.md` and `scripts/configure-mcp.py` describe Codex only.

## Solution

Support Codex and Claude Code side by side. Keep `AGENTS.md` as the shared instructions and `.agents/skills/` as the shared skills. Add a hand-maintained Claude MCP configuration that mirrors the Codex one, guarded by a parity test, and document both tools.

## User Stories

1. As a developer using Claude Code, I want the same five MCP servers as Codex (playwright, chrome_devtools, github, postman, sonarqube), so that browser verification and Sonar lookups work in either tool.
2. As a developer using Claude Code, I want Claude to load `AGENTS.md` even if I add a personal `CLAUDE.local.md`, so that the shared instructions always apply.
3. As a maintainer, I want a test to fail when the Codex and Claude MCP configurations drift, so that both tools stay on the same servers and pinned versions.
4. As a developer, I want one `docs/mcp.md` that covers setup and connection checks for both tools.

## Implementation Decisions

- Both tools stay supported; `.codex/config.toml` is unchanged.
- Claude gets all five servers in a root `.mcp.json`, under the Codex server names. Codex `env_vars` become `env` entries holding `${VAR}` references; the optional `SONARQUBE_CA_CERT` uses `${SONARQUBE_CA_CERT:-}`. GitHub uses `"type": "http"` with `Authorization: Bearer ${GITHUB_PAT_TOKEN}` and the same `X-MCP-Toolsets` header. No token value is stored.
- Only existing configuration is ported; no Claude-only subagents, commands or hooks.
- Both MCP files are maintained by hand; `backend/tests/test_mcp_config.py` checks they define the same servers, commands, arguments, URL, headers and environment variable names, fails on settings it does not know how to mirror, and applies the SonarQube rules to both. Claude Code warns about whitespace around an argument, so `.mcp.json` stores the SonarQube script with its outer whitespace stripped.
- A committed `.claude/settings.json` allows `mcp__playwright__browser_click` (mirroring Codex's `approval_mode = "approve"`) and sets `MCP_TIMEOUT` to 120000 ms (Codex's `startup_timeout_sec = 120`). Project servers are not auto-enabled; each developer approves them once. `.gitignore` ignores `.claude/settings.local.json` and `CLAUDE.local.md`.
- Skills stay in `.agents/skills/`, which Claude Code already discovers; no `.claude/skills/` links.
- A root `CLAUDE.md` contains only `@AGENTS.md`. The `AGENTS.md` files are unchanged.
- `docs/mcp.md` covers both tools; `scripts/configure-mcp.py` messages name both.
- One spec, one ticket, worked on `main` and left uncommitted for the developer to review, commit and push.
- The agent stops at `ready-for-human` and asks the developer to fill in the `.env` token placeholders before connection testing.
- The Sonar check is not run by the agent; the developer runs it manually. `scan` refuses `main`, so that run needs a workaround.

## Testing Decisions

- Configuration parity and the SonarQube server rules are covered in `backend/tests/test_mcp_config.py`.
- Server connectivity is checked with `claude mcp list` once tokens are set.

## Out of Scope

- Claude-only subagents, slash commands and hooks.
- Generating one MCP configuration from the other.
- Changing the `AGENTS.md` files, `.agents/skills/` or `skills-lock.json`.
