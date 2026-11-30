# 03: Manage profiles and recover credentials

Status: done
Blocked by: [02: Add colleagues and assign permissions](02-colleagues-and-permissions.md)
Parent: [Approved office-ordering specification](../../office-ordering/spec.md)

**What to build:** Colleagues maintain their profile and password; administrators correct email or reset credentials, and an operator can explicitly recover a locked-out sole administrator.

- [x] Account holders can edit required display names and change their own passwords. Administrators can change email without changing identity/history; duplicate addresses are rejected. Email is a login identifier and is never presented as mailbox-verified.
- [x] Password change/reset ends existing sessions. Administrator email changes also end sessions and require a new once-shown, 24-hour temporary password with forced replacement. Recovery guidance points to an administrator who confirms identity outside the app; do not add self-service email recovery.
- [x] Provide a separately named explicit operator recovery command for sole-administrator lockout. Bootstrap remains a one-time no-op after initialization and cannot be reused as credential reset or privilege escalation. Document operator use without recording live secrets.
- [x] Central session validation immediately denies revoked credentials across devices, and makes revoked sessions ineligible for future push once delivery is added. Do not trust cached grants or client state.
- [x] Use full-stack browser workflows for profile change, password change, administrator reset/email correction and old-session denial in a second context. Cover duplicate email, temporary-password expiry, unauthorized changes, identity preservation and explicit operator recovery through application/command tests. Include focused interactions and relevant Storybook states.

## Implementation and verification context

Use the approved spec and its resolved decision provenance as authority. No product discovery is required. Use existing shared design-system and application test seams where available; add only the pieces this slice needs. All application behavior is server-authorized and PostgreSQL-backed; applicable tests use synthetic isolated data and never notify colleagues. Add component stories and focused units with behavior changes, and run the relevant full-stack Playwright workflows before completion. Record checks that cannot run. Operational slices record equivalent plan/smoke/recovery evidence on isolated resources. Do not alter the parent spec or resolved decision tickets as part of claiming/completing this ticket.

## Comments

### 30 November 2026 — implementation complete

Added profile display-name editing and current-password-authorized password changes;
administrator credential reset with optional normalized email correction; and the
explicit `office.recover_administrator` operator command for the existing sole
active administrator. Every replacement revokes sessions atomically, preserves the
account ID and issues forced-replacement temporary credentials where applicable.
Bootstrap remains a no-op. Self-reset handoffs survive authentication refresh;
other colleague mutations are disabled until handoff acknowledgement.

Verification: final backend full suite passed (128 tests), including revoked
queued requests and multiple-administrator operator denial. Frontend units passed
(11 tests), including a self-reset regression;
TypeScript, ESLint, Prettier and Ruff passed. Storybook interactions passed (22),
and Linux visual checks passed (18); changed phone/desktop baselines were inspected.
Chromium full-stack workflow passed for profile/password changes, second-device
revocation, email correction/reset, forced replacement and stable identity.
Playwright MCP independently exercised those workflows and self-reset handoff
retention against a disposable synthetic PostgreSQL installation. Other E2E browser
projects remain for the build server. Standards and spec review findings were fixed
and follow-up review found no outstanding actionable findings.
