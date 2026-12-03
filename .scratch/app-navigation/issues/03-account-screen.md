# 03: Move personal settings to Account

Status: done
Blocked by: 01 — [Introduce navigation and the Menus screen](01-navigation-and-menus.md)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 38, 40–41, 46, 48, 51–55, 59

**What to build:** Give office members a dedicated Account destination containing their profile, password and notification settings, with unfinished non-credential edits preserved during navigation and existing credential and departure protections intact.

## Acceptance criteria

- [x] Account is a working persistent destination with its own URL, current-destination indication and consistent desktop/phone presentation. Remove the duplicate profile and notification sections from Office runs.
- [x] Profile display-name editing, password change, account-wide notification categories and device enable/disable remain available with their existing validation and permissions.
- [x] Preserve unsupported/denied notification states, installation guidance and explicit-user-action permission requests. Relevant foreground notices remain available when navigating between authenticated screens.
- [x] Ordinary successful account-setting saves stay on Account with a clear confirmation and persisted results after refresh. Loading, pending, failure and retry feedback remains useful.
- [x] Existing operations that end sessions or office membership retain their security flow, including password-change reauthentication, confirmed departure and last-administrator protections. Do not retain an Account screen merely to satisfy the ordinary-save destination rule.
- [x] Unfinished non-credential account forms survive navigation away and back during the same signed-in visit. Password fields and temporary credentials are excluded from navigation drafts.
- [x] Reuse the established draft behavior: saving or explicit discard clears the relevant draft; sign-out/session loss clears visit drafts; browser-supported unload warnings protect eligible unsaved work.
- [x] Direct loading, refresh, browser Back/Forward and sign-in return reach Account when permitted. Session expiry or membership removal stops protected display and prevents another account inheriting drafts.
- [x] Extend existing full-stack Playwright profile, notification and authentication workflows for the Account destination, persisted saves, draft retention/clearing, password reauthentication and departure. Keep existing private credential-handling guarantees.
- [x] Maintain relevant application/component tests, Account and settings stories, and desktop/phone visual coverage for loading, pending, failure, unsupported notifications and access-loss states.
- [x] Run applicable frontend formatting, lint, project type, unit, Storybook and visual checks; run backend Ruff and affected integration tests if backend behavior changes. Exercise Account settings and security transitions in an isolated local application with Playwright MCP, and report results or blocked checks.

## Comments

- Implemented `/account` as a persistent destination with profile, password, notification/device settings and departure controls, removing their Office runs copy. Existing password reauthentication and confirmed departure callbacks are unchanged.
- Display-name drafts use the shared account-visit memory store and clear on successful save/discard; password inputs unmount on navigation and never enter that store. Added Account/session-return, cross-account cleanup, unload-warning, retry and credential-exclusion component tests. Notification settings now show loading, save progress, confirmation and a load retry action.
- Extended profile-recovery E2E for Account direct sign-in return, Back/Forward, drafts/discard/sign-out clearing, persisted names and password reauthentication; notification E2E now uses Account. Added composed Account, loading, failure and unsupported-notification stories alongside existing profile pending/error and device-state stories.
- Verification: frontend formatting, ESLint, project type checks and all 46 Vitest tests pass. Shared Storybook interactions, desktop/phone visual review and isolated Playwright MCP verification are pending integration verification; this ticket remains open until those acceptance checks complete. No backend behavior changed.

## Integration verification

Completed on `integration/app-navigation`. See [shared verification](../verification.md) for checks, browser workflows, review fixes and the notification recording limitation.
