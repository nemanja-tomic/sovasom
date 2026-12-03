# 03: Move personal settings to Account

Status: ready-for-agent
Blocked by: 01 — [Introduce navigation and the Menus screen](01-navigation-and-menus.md)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 38, 40–41, 46, 48, 51–55, 59

**What to build:** Give office members a dedicated Account destination containing their profile, password and notification settings, with unfinished non-credential edits preserved during navigation and existing credential and departure protections intact.

## Acceptance criteria

- [ ] Account is a working persistent destination with its own URL, current-destination indication and consistent desktop/phone presentation. Remove the duplicate profile and notification sections from Office runs.
- [ ] Profile display-name editing, password change, account-wide notification categories and device enable/disable remain available with their existing validation and permissions.
- [ ] Preserve unsupported/denied notification states, installation guidance and explicit-user-action permission requests. Relevant foreground notices remain available when navigating between authenticated screens.
- [ ] Ordinary successful account-setting saves stay on Account with a clear confirmation and persisted results after refresh. Loading, pending, failure and retry feedback remains useful.
- [ ] Existing operations that end sessions or office membership retain their security flow, including password-change reauthentication, confirmed departure and last-administrator protections. Do not retain an Account screen merely to satisfy the ordinary-save destination rule.
- [ ] Unfinished non-credential account forms survive navigation away and back during the same signed-in visit. Password fields and temporary credentials are excluded from navigation drafts.
- [ ] Reuse the established draft behavior: saving or explicit discard clears the relevant draft; sign-out/session loss clears visit drafts; browser-supported unload warnings protect eligible unsaved work.
- [ ] Direct loading, refresh, browser Back/Forward and sign-in return reach Account when permitted. Session expiry or membership removal stops protected display and prevents another account inheriting drafts.
- [ ] Extend existing full-stack Playwright profile, notification and authentication workflows for the Account destination, persisted saves, draft retention/clearing, password reauthentication and departure. Keep existing private credential-handling guarantees.
- [ ] Maintain relevant application/component tests, Account and settings stories, and desktop/phone visual coverage for loading, pending, failure, unsupported notifications and access-loss states.
- [ ] Run applicable frontend formatting, lint, project type, unit, Storybook and visual checks; run backend Ruff and affected integration tests if backend behavior changes. Exercise Account settings and security transitions in an isolated local application with Playwright MCP, and report results or blocked checks.
