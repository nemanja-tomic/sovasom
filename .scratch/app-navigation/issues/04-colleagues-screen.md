# 04: Move administration to Colleagues

Status: done
Blocked by: 01 — [Introduce navigation and the Menus screen](01-navigation-and-menus.md)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 3–4, 39–41, 48, 51–55, 57, 59

**What to build:** Give office administrators a dedicated Colleagues destination for colleague accounts, office membership and permissions, preserving eligible drafts and all existing credential-handoff and destructive-action protections.

## Acceptance criteria

- [x] Colleagues has a distinct URL and appears in navigation only for current office administrators. Remove the duplicate administration section from Office runs.
- [x] Non-administrators cannot enter the Colleagues screen by a direct URL or bypass existing server authorization through direct operations; restricted destinations show an explanation and an Office runs link.
- [x] Preserve colleague creation, display of access/permissions, credential reset, email correction, separate administrator/menu-maintainer grants, office-membership removal/restoration and account deletion.
- [x] Ordinary successful edits stay on Colleagues with confirmation and persisted state after refresh. Existing destructive confirmations, last-administrator safeguards and effects on active runs/requests remain intact.
- [x] Private once-shown credential handoffs remain secure and usable, including self-reset or self-email-change flows that end the administrator's session. Refresh/access-loss handling must not prematurely erase an active required handoff or turn it into a reusable navigation draft.
- [x] Unfinished non-credential colleague forms survive navigation during the same signed-in visit and remain scoped to the correct colleague and action. Never save passwords or temporary credentials in draft state.
- [x] Reuse the established draft behavior: saving or explicit discard clears the relevant draft; sign-out/session loss clears visit drafts; supported unload warnings apply to eligible unfinished changes.
- [x] If administrator permission is removed while the screen or a form is open, stop displaying privileged data and prevent further administration actions. Explain the loss of access without retaining protected colleague information.
- [x] Direct loading, refresh, browser Back/Forward and sign-in return work when access is permitted. No draft or previously privileged view passes into another account's visit.
- [x] Extend existing full-stack Playwright colleague and account-deletion workflows for the dedicated screen, eligible drafts, direct forbidden access, permission loss and private credential handoffs. Retain backend authorization and membership regression coverage.
- [x] Maintain relevant application/component tests, colleague-management stories and desktop/phone visual coverage for normal, pending, rejected, confirmation, credential-handoff and access-loss states.
- [x] Run applicable frontend formatting, lint, project type, unit, Storybook and visual checks; run backend Ruff and affected integration tests if backend behavior changes. Exercise administration with synthetic colleagues in an isolated local application using Playwright MCP, and report results or blocked checks.


## Implementation notes

Implemented the administrator-only `/colleagues` screen, scoped creation/email drafts and explicit discard controls. Drafts clear when administrator permission disappears. Private credential handoffs live outside navigation drafts and remain visible until acknowledged even when a session refresh rejects access; self-reset still returns to sign-in. Supported unload warnings cover both unfinished forms and active handoffs.

Updated Colleagues/Account-deletion browser workflows and Menus role-toggle navigation/synchronization. Existing server authorization, destructive confirmation and membership behavior are unchanged.

Local verification: frontend format, lint and project type checks passed; all 44 unit tests passed. Shared Storybook, visual, full-stack workflow and Playwright MCP verification are pending on the integration branch; do not close this ticket until those checks complete. Added Colleagues screen/access-loss stories for shared desktop/phone coverage.

## Integration verification

Completed on `integration/app-navigation`. See [shared verification](../verification.md) for checks, browser workflows, review fixes and the notification recording limitation.
