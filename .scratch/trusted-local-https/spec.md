# Trusted local HTTPS

Status: ready-for-agent

## Problem Statement

Local installations serve `https://localhost:<port>` through Caddy with a certificate from
Caddy's internal development CA. Caddy keeps that CA in each Compose project's `caddy_data`
volume and cannot add it to the host trust store from inside the container. Browsers
therefore show a certificate warning on every local stack, and the documentation tells
developers to click through it. Disposable verification stacks are separate Compose
projects, so each one gets a new CA and a new warning. This affects the developer's own
browsers and the Playwright MCP and Chrome DevTools MCP browsers, which keep certificate
validation enabled.

Some contributors use corporate MacBooks without an administrator password, and Windows
contributors run the stack inside WSL2. A fix that needs administrator rights or that
works only on macOS would leave them with the warnings.

A self-signed certificate would not solve this: browsers only stop warning when the
certificate chains to a CA that the user's machine trusts.

## Solution

A new `scripts/local-tls.py` creates one local development CA per developer and trusts it
for the current user only, so no administrator password is needed. The CA can only sign
`localhost`, `127.0.0.1` and `::1`. Its private key lives in a per-user folder outside the
repository that only the owner can read. From that CA the script issues a `localhost`
certificate, which Caddy serves through the existing `TLS_CONFIGURATION` placeholder.

Once the CA exists, every local stack uses it automatically: the personal installation and
each disposable verification stack. When no CA exists, as on the build server, stacks keep
using Caddy's internal certificate, as they do today. Tests keep skipping certificate
checks, so the same test code runs locally and in CI.

Trust is added per platform:
- **macOS:** the user's login keychain, with trust settings for the current user only.
  macOS asks for the user's own login password.
- **WSL2:** the Windows current-user root store, through `certutil.exe` via WSL interop.
  The Windows browsers use this store. If interop is disabled, the script prints the
  manual command.
- **Other platforms, or trust blocked by device management:** the command fails with a
  clear message and a link to the docs, and stacks keep today's behavior.

## User Stories

1. As a developer, I want my local browsers to open local stacks without certificate warnings, so that I don't have to click through them on every stack.
2. As a developer on a corporate MacBook without an administrator password, I want to trust the local CA for my user only, so that I can use trusted local HTTPS without administrator rights.
3. As a Windows developer running the stack in WSL2, I want the CA trusted in my Windows user's certificate store, so that Chrome and Edge on Windows trust local stacks.
4. As a coding agent, I want the Playwright MCP and Chrome DevTools MCP browsers to trust local stacks, so that browser verification needs no certificate bypass.
5. As a developer, I want one explicit command to create and trust the CA, so that my trust store only changes when I choose to change it.
6. As a developer, I want a status command that shows whether the CA exists, whether it is trusted and when it and the `localhost` certificate expire, so that I can tell why a browser still warns.
7. As a developer, I want an uninstall command that removes the trust entry and deletes the CA, its key and the certificate, so that I can fully revert the setup.
8. As a developer, I want the CA restricted to `localhost`, `127.0.0.1` and `::1`, so that a leaked CA key cannot be used to impersonate other websites to me.
9. As a developer, I want the CA key stored outside the repository in a folder only I can read, so that it is never committed and other users on the machine cannot use it.
10. As a developer, I want disposable verification stacks to use the trusted certificate automatically, so that a new stack is trusted without another step.
11. As a developer with an existing personal installation, I want the install command to switch that installation to the trusted certificate, so that I don't need to reinitialize it.
12. As a developer, I want plain `docker compose up -d` to keep serving the trusted certificate, so that ordinary restarts need no extra step.
13. As a developer, I want the `localhost` certificate reissued automatically when it is missing or close to expiry, so that the warnings don't come back.
14. As a developer, I want stacks to fall back to Caddy's internal certificate when no CA exists or trust failed, so that local HTTPS never breaks.
15. As the project owner, I want CI and the build server to behave exactly as today, so that this change cannot affect verification or releases.
16. As the project owner, I want production TLS configuration left unchanged, so that local development certificates can never reach a deployed host.

## Implementation Decisions

- **Certificate generation:** `scripts/local-tls.py` uses the existing `cryptography==51.0.0` dependency. mkcert is not used: it would be a new host tool, and its install step needs administrator rights on macOS. Giving Caddy a stable root CA was also rejected, because it would change global options in the Caddyfile that production uses.
- **Subcommands:**
  - `install`: create the CA if it is missing, trust it, issue the `localhost` certificate and configure the personal installation's `.env`.
  - `status`: report whether the CA exists, whether it is trusted, and both expiry dates.
  - `uninstall`: remove the trust entry, then delete the CA, its key and the certificate.
- **CA:**
  - Valid for 5 years.
  - Critical name constraints permit only DNS `localhost` and IP `127.0.0.1/32` and `::1/128`.
  - Stored in a per-user data folder outside the repository, with owner-only permissions. Under WSL2 this is in the Linux home.
- **`localhost` certificate:**
  - Covers `localhost`, `127.0.0.1` and `::1`.
  - Valid for 365 days, which stays within Apple's 825-day limit for certificates from user-trusted CAs.
  - Reissued when missing or within 30 days of expiry, by `install`, `scripts/setup.py` or `scripts/verify-stack.py`.
  - When the CA expires, running `install` again replaces the CA and its trust entry.
- **Trust:**
  - **macOS:** `security add-trusted-cert -r trustRoot -k ~/Library/Keychains/login.keychain-db`, without `-d`.
  - **WSL2:** detected from the WSL environment. Calls `certutil.exe -user -addstore Root` with a path converted by `wslpath -w`.
  - **Anything else:** not supported. `install` prints manual steps and exits non-zero.
  - Trust is changed only by `local-tls.py`, never by `setup.py` or `verify-stack.py`.
- **Stack wiring:**
  - When a CA exists, `install`, `setup.py` and `verify-stack.py` write `TLS_CONFIGURATION` and the certificate folder location into that stack's `.env`.
  - `compose.yaml` passes `TLS_CONFIGURATION` to `web` and mounts the certificate folder read-only.
  - When no CA exists, these values stay unset and Caddy uses its internal certificate. No CI-specific detection is needed.
  - Only the `localhost` certificate and its key are mounted into Caddy, never the CA key.
- **Existing personal installation:** `install` updates `.env` and tells the developer to run `docker compose up -d web`. It doesn't re-run `setup.py`, which is gated for existing databases.
- **Unchanged:**
  - Playwright's `ignoreHTTPSErrors`.
  - The `verify=False` client in `verify-stack.py`.
  - `compose.release.yaml`, `Caddyfile` and production TLS.
- **No ADR:** this is a real trade-off but easy to reverse. No glossary terms.

## Testing Decisions

- CLI tests run `local-tls.py` as a subprocess, with fake `security`, `certutil.exe` and `wslpath` on `PATH` and a temporary data folder. Cover:
  - macOS and WSL2 trust commands and their arguments, including that `-d` is absent.
  - Unsupported platforms and failed trust exit non-zero with guidance.
  - Repeated `install` runs are idempotent.
  - `uninstall` removes the trust entry and every file.
- Certificate tests check:
  - The CA name constraints and both validity periods.
  - The `localhost` certificate chains to the CA and covers exactly the three names.
  - Reissue near expiry.
  - Owner-only file permissions.
- Wiring tests check that `setup.py` and `verify-stack.py` set the TLS values only when a CA exists, and that the rendered Compose configuration mounts only the certificate and its key, read-only.
- Manual browser verification on macOS: after `install`, a disposable stack opens without a warning in Chrome, Safari, Playwright MCP and Chrome DevTools MCP. WSL2 verification is reported as blocked if no Windows machine is available.

## Out of Scope

- Firefox.
- Native Linux trust.
- Phones and other devices, LAN hostnames and IP addresses.
- Push notification and service worker behavior.
- Production and deployed TLS.
- Removing certificate bypasses from tests or CI.

## Documentation

- **README quick start:** optional `local-tls.py install` step. Remove "accept the local development certificate" when trusted.
- **`docs/development.md`:**
  - Explain the trusted local CA and its commands.
  - List the macOS and WSL2 support and the fallback.
  - Replace the current advice to accept the warning.
- **`docs/mcp.md`:** the Browser tools section points to the trusted local CA instead of accepting the warning.
