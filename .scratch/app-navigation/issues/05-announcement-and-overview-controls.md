# 05: Separate run announcement and overview controls

Status: done
Blocked by: 02 — [Separate run history and protect historical requests](02-run-history-and-personal-outcomes.md)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 9, 11–14, 19, 24–27, 42–44, 48, 53–55, 59

**What to build:** Let colleagues announce a run on a dedicated screen and return to the active-run overview. Keep deadline changes and cancellation in that overview, with cancellation leading to the permission-filtered terminal summary established by ticket 02.

## Acceptance criteria

- [x] Office runs keeps a prominent active-run postcard or an empty state with an announcement entry point. The announcement form lives on a separate contextual screen with its own URL and an Office runs link.
- [x] Use the existing generated title, closing-duration rules and quick choices. Preserve server validation and the single-active-run constraint, including a competing announcement while the form is open.
- [x] Successful announcement returns to Office runs with the newly active run and useful confirmation. Failed or conflicting submissions leave a usable form or current-run explanation without silently announcing another run.
- [x] Preserve unfinished announcement choices during navigation in the same visit using established eligible-draft handling; clear on successful announcement, explicit discard, sign-out or session loss. Apply supported unload warnings where work would be discarded.
- [x] Deadline changes and early-close controls remain in the active-run overview with existing runner permissions. Ticket 07 owns the early-close transition into the separate Runner's list; preserve the working shopping flow until then.
- [x] Runner or administrator cancellation remains on the overview with confirmation and an optional reason. Successful cancellation opens that run's terminal summary under ticket 02's authorization boundary and immediately frees the active slot.
- [x] Administrator permission alone adds no runner-only deadline or early-close authority. Recheck current permissions and server revisions when actions are submitted.
- [x] Announcement and overview links load authoritative state on direct navigation and refresh. Browser Back/Forward does not repeat a successful announcement or restore invalid actions.
- [x] If the run changes phase, ends, or another run replaces it while the overview or form is open, reconcile with current state. Preserve the selected run identity when showing a terminal summary and remove obsolete actions.
- [x] Keep the approved overview content boundary as other run-screen tickets land: active status, the viewer's saved-request summary and contextual actions. Preserve working request/shopping functionality until its own extraction ticket completes.
- [x] Extend full-stack Playwright run workflows for direct announcement navigation, success return, duplicate/racing announcements, deadline changes, confirmed cancellation, terminal-summary privacy and refresh/Back behavior. Reuse existing HTTP lifecycle tests where backend contracts are unchanged.
- [x] Maintain relevant announcement/overview stories, component tests and desktop/phone visual coverage for empty, active, validation, pending, conflict, cancellation-confirmation and terminal states.
- [x] Run applicable frontend formatting, lint, project type, unit, Storybook and visual checks; run backend Ruff and affected integration tests if backend behavior changes. Exercise announcement, deadline changes and cancellation in an isolated local application with Playwright MCP, and report results or blocked checks.

## Integration verification

Completed on `integration/app-navigation`. See [shared verification](../verification.md) for checks, browser workflows, review fixes and the notification recording limitation.
