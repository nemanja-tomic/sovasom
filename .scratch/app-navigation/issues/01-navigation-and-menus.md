# 01: Introduce navigation and the Menus screen

Status: done
Blocked by: None (can start immediately)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 1–8, 36–37, 40, 42–43, 46–48, 50, 52–55, 57, 59

**What to build:** Introduce working Office runs and Menus destinations in the authenticated application, so colleagues can browse shop menus and menu maintainers can edit them without losing unfinished changes when moving between screens. Establish screen URLs, shared navigation and visit-scoped draft handling through this complete workflow.

## Acceptance criteria

- [x] Desktop has horizontal navigation beneath the header; phones have a compact two-column navigation grid. The current destination is clear, keyboard accessible and consistent with the approved Postcard Club design, without horizontal overflow.
- [x] Office runs and Menus have distinct working URLs. Direct loading, refresh, bookmarked reopening and browser Back/Forward work in the running deployment, including serving fallback where needed.
- [x] Shared navigation supports the agreed destinations as their tickets ship. Existing workflows remain usable during incremental screen extraction; no placeholder destination replaces a working workflow.
- [x] Signed-out visitors retain their requested internal destination through successful authentication when permitted. Forced password setup, sign-out, session expiry and office-access denial retain their existing security behavior.
- [x] Missing or forbidden destinations show a useful message and an Office runs link. Current permissions govern destination visibility and access, including after authentication and refreshed identity changes.
- [x] Move shop-menu browsing and maintenance onto Menus and remove their duplicate home-screen section. All current members can browse; only menu maintainers can add, edit, reorder, retire or change availability and prices. Preserve existing server enforcement and saved-request snapshot rules.
- [x] Menu saves stay on Menus with a clear confirmation and persisted results after refresh. Loading, pending, failure and retry states remain usable.
- [x] Unfinished non-credential menu forms survive navigation away and back within the same signed-in visit, scoped to the current account and item. Establish reusable draft handling that later form screens can adopt without a new test-only interface.
- [x] Saving or explicit discard clears the relevant draft. Sign-out or session loss clears visit drafts; another account cannot inherit them. Draft storage excludes passwords and temporary credentials and requires no cross-refresh persistence.
- [x] Where supported by the browser, warn before refresh or tab closure discards unsaved work. Test the behavior without relying on custom native-dialog wording.
- [x] If menu-maintainer permission is removed while editing, stop editing actions and show an explanation while preserving only permitted draft contents. Office-access loss stops exposure of protected content.
- [x] Extend the existing full-stack Playwright menu and authentication workflows for screen URLs, Back/Forward, sign-in return, persisted saves, draft retention/clearing and role changes. Use synthetic data and existing browser projects.
- [x] Maintain stories and relevant component, Storybook and desktop/phone visual coverage for the shell, navigation and moved menu states; inspect intentional visual changes.
- [x] Run applicable frontend formatting, lint, project type, unit, Storybook and visual checks; run backend Ruff and affected HTTP integration tests if backend behavior changes. Exercise navigation and menu workflows in an isolated local application with Playwright MCP, and report results or blocked checks.

## Comments

- Implemented on `ticket/app-navigation-01`: Office runs (`/runs`) and Menus (`/menus`), internal history navigation, account-scoped memory-only menu drafts, unload warning, permission-loss read-only drafts, and authentication/session cleanup. Existing Caddy SPA fallback supports direct screen loads; incremental profile and colleague workflows remain on Office runs until their tickets ship.
- Added RTL coverage for navigation, menu draft retention/discard, sign-in return, permission loss and session loss. Extended the full-stack menu workflow for direct entry, Back/Forward, persisted saves, draft retention/clearing and role changes. Added shell/menu-draft stories, component navigation interaction, and desktop/phone shell visual cases.
- Verification: frontend formatting, ESLint, project type checks and all 41 Vitest tests pass. Storybook build passed before the final story additions. Shared Storybook interaction, Linux visual baseline review/update, full-stack execution and isolated Playwright MCP verification are pending integration verification; this ticket is not marked done until those acceptance checks complete. No backend behavior changed.

## Integration verification

Completed on `integration/app-navigation`. See [shared verification](../verification.md) for checks, browser workflows, review fixes and the notification recording limitation.
