# 02: `status` and `uninstall` on macOS

Status: ready-for-agent
Type: task
Blocked by: 01

Part of the [trusted local HTTPS spec](../spec.md).

## What to build

A developer can check the state of the local development CA and fully revert it.

The status command shows:
- whether the CA exists
- whether it is trusted for the current user
- when the CA and the `localhost` certificate expire

The uninstall command removes the keychain trust entry and deletes the CA, its key and the
`localhost` certificate. Stacks then fall back to Caddy's internal certificate.

## Acceptance criteria

- [ ] The status command reports whether the CA exists, whether it is trusted, and both expiry dates.
- [ ] The status command exits successfully when no CA exists and says so.
- [ ] Status never changes trust or files.
- [ ] Uninstall removes only this CA's trust entry from the login keychain.
- [ ] Uninstall deletes the CA, its key and the `localhost` certificate.
- [ ] Uninstall removes the TLS settings from the personal installation's `.env` and tells the developer to restart `web`.
- [ ] Running uninstall when nothing is installed succeeds without changes.
- [ ] After uninstall, the personal installation serves Caddy's internal certificate again.
- [ ] CLI tests with a fake `security` on `PATH` cover:
  - status with and without a CA
  - status for a trusted and an untrusted CA
  - uninstall removing the trust entry and every file
  - repeated uninstall
- [ ] The development guide documents both commands.
- [ ] Ruff and the relevant tests pass.
