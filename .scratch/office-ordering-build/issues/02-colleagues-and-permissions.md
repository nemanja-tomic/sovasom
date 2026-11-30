# 02: Add colleagues and assign permissions

Status: done
Blocked by: [01: Bootstrap and sign into the private office](01-bootstrap-private-office.md)
Parent: [Approved office-ordering specification](../../office-ordering/spec.md)

**What to build:** An office administrator adds a colleague, privately hands over a temporary password and assigns office responsibilities; the colleague must choose a personal password before entering the office.

- [x] Administrator-only account creation requires a display name and unique login email, creates office membership and shows a generated temporary password once for private handoff after identity confirmation outside the app. Existing passwords cannot be retrieved; no SMTP, public registration or invitations are introduced.
- [x] Temporary passwords expire after 24 hours. Until a personal password is set, authenticated temporary-credential access is restricted to credential setup, not office reads/actions. Successful replacement invalidates the temporary credential and existing sessions; expired credentials show administrator-recovery guidance.
- [x] Administrators can explicitly grant/revoke equal administrator authority and separate menu-maintainer permission. All current members retain ordinary member capabilities. Initial maintainer rights from bootstrap do not imply every administrator is a menu maintainer.
- [x] Block demotion of the last administrator atomically, including concurrent demotions. Deny permission-management and account-creation API calls from ordinary members regardless of UI visibility. Keep account emails restricted to holder/administrators.
- [x] Demo two distinct accounts through the browser from administrator creation to forced password replacement and ordinary-member access. Cover duplicate email, once-only password presentation, exact expiry boundary, direct API authorization and concurrent last-administrator protection with backend/PostgreSQL tests; add focused UI tests and stories for credential handoff, validation and denied/error states.

## Implementation and verification context

Use the approved spec and its resolved decision provenance as authority. No product discovery is required. Use existing shared design-system and application test seams where available; add only the pieces this slice needs. All application behavior is server-authorized and PostgreSQL-backed; applicable tests use synthetic isolated data and never notify colleagues. Add component stories and focused units with behavior changes, and run the relevant full-stack Playwright workflows before completion. Record checks that cannot run. Operational slices record equivalent plan/smoke/recovery evidence on isolated resources. Do not alter the parent spec or resolved decision tickets as part of claiming/completing this ticket.


## Comments

### Implemented — 30 November 2026

- Added administrator-only colleague creation with normalized unique login emails, membership, independently assigned grants and once-only temporary credential handoff. Passwords remain hashed; temporary credentials expire at exactly 24 hours and authorize credential setup only.
- Personal password replacement serializes with login/setup, rejects reuse of the temporary password, revokes every existing session and requires a new sign-in. Expired credentials retain administrator-recovery guidance and can sign out.
- Grant mutations serialize through the PostgreSQL installation row and recheck the acting administrator after the lock. Concurrent self-demotions leave one administrator. Checkbox updates change only the selected grant, preserving independent changes from other administrators. Colleague emails remain administrator-only; account holders retain their own email.
- Added Postcard Club colleague management and password setup components, focused units, relevant pending/validation/denied/error stories, six reviewed Linux visual baselines and a two-account browser workflow including grant/revoke and reload persistence.
- Verification: full backend suite 123 passed on isolated PostgreSQL; frontend units 9 passed; Linux Storybook interactions/visuals 32 passed; integrated Chromium/Firefox/WebKit/phone browser checks 28 passed. Ruff, Prettier, ESLint, TypeScript and production/Storybook builds passed. Playwright MCP exercised administrator creation, once-only handoff, forced replacement, ordinary access and expired temporary-session sign-out with disposable accounts.
- Standards review: expired-session sign-out and duplicated profile serialization findings fixed; reviewer confirmed no remaining findings. Spec review: stale checkbox permission overwrite and expiry guidance findings fixed with regressions; reviewer confirmed no remaining findings.
- Existing service-restart scenarios were not rerun for this slice; changed workflow reload/re-login persistence was verified. Remote CI and deployment were not invoked. Test installation and PostgreSQL resources were disposable; existing operator data/configuration was preserved.
