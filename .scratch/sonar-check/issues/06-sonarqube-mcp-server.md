# 06: Read-only SonarQube MCP server for agents

Status: ready-for-agent
Type: task
Blocked by: None (can start immediately)

Part of the [Sonar check spec](../spec.md).

## What to build

Coding agents can look up SonarQube Cloud findings, rule explanations, quality gate
details, coverage gaps and duplications through the official SonarQube MCP server while
fixing a failing Sonar check. They no longer have to rely only on the one-line findings
from `scan` or ask a human to open the web interface. The Sonar check `scan` command
remains the only gate for `Status: done`; the MCP server is a lookup aid.

The repository's MCP configuration gains a `sonarqube` server. It runs the official
SonarQube MCP container image, pinned to an exact stable tag, over stdio. The server is
fixed to this project's SonarQube Cloud organization and project key, which are public
and already in the scanner properties, and runs in read-only mode with a narrow toolset.
It reuses the developer's existing `SONAR_TOKEN`, the same one the Sonar check uses, so no
second token is needed. The token stays out of committed configuration and container
arguments.

## Acceptance criteria

- [ ] The committed MCP configuration defines a `sonarqube` server that runs the official SonarQube MCP image pinned to an exact stable tag. Verify the tag against official releases at implementation time.
- [ ] The server runs with read-only mode enabled, so no tool can change issue or hotspot statuses.
- [ ] Enabled toolsets are limited to read lookups useful for fixing findings: issues, rules, quality gates, security hotspots, measures, coverage and duplications. Snippet analysis is not enabled, so analysis cannot stand in for the Sonar check.
- [ ] The organization and project key are fixed in the server configuration, so tools need no project or organization arguments.
- [ ] The server gets its token from the developer's existing `SONAR_TOKEN` through environment forwarding. Its MCP token variable is mapped from `SONAR_TOKEN` without storing the token in committed configuration or passing it as an argument value. `configure-mcp` keeps working, and its tests are updated if its exports change.
- [ ] The MCP setup doc describes the server, the Docker prerequisite, the shared token and its read-only scope, and adds it to the connection checks.
- [ ] The agent instructions say:
  - Use the SonarQube MCP server to look up a failing Sonar check's findings on the spec branch, rule details and coverage gaps.
  - Only `scan` decides whether a ticket can be done.
- [ ] Startup and tool discovery are smoke-tested: the server is listed with the expected read-only tools, and a read-only lookup of the project's quality gate status succeeds.
- [ ] The public configuration check, Ruff and any affected script tests pass.
