# 03: Disposable stacks and setup use the trusted certificate automatically

Status: ready-for-agent
Type: task
Blocked by: 01

Part of the [trusted local HTTPS spec](../spec.md).

## What to build

Once a developer has installed the local development CA, every new local stack serves a
trusted `localhost` certificate with no extra step:
- a personal installation created by setup
- each disposable verification stack

A new disposable stack opens without a warning in the Playwright MCP and Chrome DevTools
MCP browsers. Where no CA exists, as on the build server, behavior is unchanged.

## Acceptance criteria

- [ ] When a CA exists, setup and the verification stack harness reissue the `localhost` certificate if it is missing or within 30 days of expiry.
- [ ] When a CA exists, they write the TLS settings into that stack's `.env`.
- [ ] When no CA exists, setup and the harness leave the TLS settings unset, without any CI-specific detection.
- [ ] Setup and the harness never create a CA or change trust.
- [ ] The rendered Compose configuration for a verification stack mounts only the certificate and its key, read-only.
- [ ] Existing certificate bypasses in Playwright and in the harness's HTTP client are unchanged.
- [ ] The e2e workflow on the build server is unchanged.
- [ ] Tests cover setup and the harness with and without a CA, and the rendered mount.
- [ ] The MCP guide's browser tools section points to the trusted local CA instead of accepting the warning.
- [ ] The development guide's browser and integration section stops telling developers to accept the warning once the CA is trusted.
- [ ] Ruff, the new tests and the existing backend suite pass.
- [ ] Browser check: a new disposable stack opens without a certificate warning in the Playwright MCP and Chrome DevTools MCP browsers.
