# 01: Trusted `localhost` certificate for the personal installation on macOS

Status: ready-for-agent
Type: task
Blocked by: None (can start immediately)

Part of the [trusted local HTTPS spec](../spec.md).

## What to build

On macOS, a developer runs one explicit install command. It creates a local development CA
for that developer and trusts it for their user only, without an administrator password.
It then issues a `localhost` certificate and switches the personal installation to it.
After restarting `web`, the personal installation opens without a certificate warning in
Chrome and Safari.

Without a CA, local stacks work exactly as today with Caddy's internal certificate.

## Acceptance criteria

- [ ] The install command creates the CA only if it is missing.
- [ ] The CA is valid for 5 years.
- [ ] The CA has critical name constraints that permit only DNS `localhost`, IP `127.0.0.1/32` and IP `::1/128`.
- [ ] The CA and its key are stored in a per-user data folder outside the repository, with owner-only permissions.
- [ ] Trust is added to the login keychain as a root trusted by the current user only, never in the admin trust domain and never in the System keychain.
- [ ] The `localhost` certificate chains to the CA and covers exactly `localhost`, `127.0.0.1` and `::1`.
- [ ] The `localhost` certificate is valid for 365 days.
- [ ] The `localhost` certificate is reissued when it is missing or within 30 days of expiry.
- [ ] Running install again with a valid CA and certificate changes nothing.
- [ ] An expired CA is replaced, together with its trust entry.
- [ ] Install writes the TLS settings and certificate folder location into the personal installation's `.env`.
- [ ] Install tells the developer to run `docker compose up -d web`.
- [ ] Install never re-runs setup.
- [ ] Compose passes the TLS setting to `web` and mounts only the certificate and its key, read-only. The CA key is never mounted.
- [ ] Without these `.env` values, Compose still renders and Caddy uses its internal certificate.
- [ ] Production Compose and the Caddyfile are unchanged.
- [ ] On an unsupported platform, install exits non-zero with manual steps and a docs link.
- [ ] If trust fails, for example because device management blocks it, install exits non-zero with guidance, and the stack keeps working with Caddy's internal certificate.
- [ ] CLI tests run the script as a subprocess, with a fake `security` on `PATH` and a temporary data folder. They cover:
  - the trust arguments, including that the admin-domain flag is absent
  - idempotent install
  - an unsupported platform
  - failed trust
- [ ] Certificate tests cover:
  - the name constraints
  - both validity periods
  - the chain
  - the names in the `localhost` certificate
  - reissue near expiry
  - owner-only permissions
- [ ] The README quick start and the development guide describe the optional install step, macOS support and the fallback, and stop telling developers to accept the warning once the CA is trusted.
- [ ] Ruff, the new tests and the existing backend suite pass. The public configuration check passes.
- [ ] Browser check: the personal installation opens without a warning in Chrome and Safari on macOS.
