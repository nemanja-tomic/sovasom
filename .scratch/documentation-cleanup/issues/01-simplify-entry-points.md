# 01: Simplify documentation entry points

Status: done
Type: task
Blocked by: None

Implement the [documentation cleanup](../spec.md) approved in conversation.

## Acceptance

- README leads to development, first deployment and operations.
- Current procedures replace stale ticket-era claims; accepted limitations remain visible.
- Configuration, scripts and testing have clear authoritative references.
- Existing detailed runbooks remain reachable; old onboarding links still resolve.
- MCP setup command has a specific name and its tests pass.
- Relative links/anchors, public examples and relevant checks pass.

## Completion

Replaced the long README with a 40-line quick start and development/deployment/
operations entry points. Consolidated configuration and script roles; extracted
TLS, testing and notification references; preserved specialist recovery/device
procedures and the old onboarding URL as a signpost. Corrected stale feature and
acceptance claims without changing application, infrastructure or workflow behavior.
Renamed the MCP helper to `configure-mcp.py` and updated its existing tests.

Documented the source-level first-DNS-certificate prerequisite (`current` must
already exist) alongside accepted worker/VAPID limitations. No operational fix or
live verification is claimed by this documentation cleanup.

Validation: 12 affected MCP/public-config tests passed; Ruff, public Terraform
example checks (4 files), Prettier, diff whitespace and 127 relative links/anchors
plus script references across 23 documents passed. Confirmed supported helper
`--help` output and that the renamed MCP script is byte-identical to its prior
implementation. Browser/full-stack/live deployment checks were not run because
no UI, database, deployment logic or workflow policy changed.
