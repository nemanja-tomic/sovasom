# 07: Separate the runner's shopping workflow

Status: done
Blocked by: 02 — [Separate run history and protect historical requests](02-run-history-and-personal-outcomes.md)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 11, 19–23, 25–27, 34, 42–44, 48, 59

**What to build:** Give the runner a dedicated Runner's list during Shopping, including unavailable quantities and Everything collected. Connect early closing to that screen and show the permitted terminal summary when the run finishes or is cancelled.

## Acceptance criteria

- [x] The runner can open a dedicated shopping-list URL from Office runs during Shopping, with the correct parent-destination indication and an Office runs link. Remove the full shopping list from the active-run overview.
- [x] Keep the shopping list consolidated by shop, item, coffee choice and identical note, with colleague contributions and preserved submitted details. Existing grouping and snapshot rules remain unchanged.
- [x] Record unavailable quantities against the correct contributions on the Runner's list, preserving existing validation, authoritative revisions and persisted results after refresh.
- [x] Everything collected is on the Runner's list. Successful collection immediately frees the active slot and opens the run's terminal summary with ticket 02's role-specific information boundary.
- [x] Early closing from the overview opens the Runner's list when the resulting phase is Shopping. If closing instead cancels an empty run under existing rules, open its terminal summary without offering invalid shopping actions.
- [x] Keep deadline changes, early closing and runner/administrator cancellation on the active-run overview. Do not expand administrator permissions into runner-only shopping, unavailable-quantity or collection actions.
- [x] Direct shopping-list URLs are usable only under the existing runner/Shopping rules; denied or unavailable destinations explain the current state and offer Office runs. Recheck authorization on server operations, independently of navigation.
- [x] If the run ends while the shopping screen is open, show terminal state and remove obsolete controls. A former runner without administrator permission no longer sees other colleagues' historical requests or consolidated shopping/contribution data, including previously loaded privileged views.
- [x] Direct loading, refresh, browser Back/Forward and sign-in return retain the selected run identity. A newer active run must not replace the target of an older link, and browser navigation must not repeat collection.
- [x] Loading, pending, offline, rejected/stale-revision and retry states remain usable. A failed collection or unavailable-quantity write must not imply that it succeeded.
- [x] Extend existing full-stack Playwright lifecycle workflows through early close, consolidated shopping, unavailable quantities, collection, slot release and terminal views. Cover a non-administrator runner, administrator-without-runner authority, empty-run closing and concurrent cancellation.
- [x] Retain relevant backend HTTP tests for lifecycle permissions, unavailable quantities, races and historical filtering; update affected assertions to match the administrator-only history contract.
- [x] Maintain relevant shopping/overview stories, component tests and Storybook/desktop/phone visual coverage, including Shopping, contribution details, pending/failure, collected, cancelled and access-loss states.
- [x] Run applicable frontend formatting, lint, project type, unit, Storybook and visual checks; run backend Ruff and affected integration tests if backend behavior changes. Exercise shopping, unavailable quantities, early close and collection with synthetic data in an isolated local application using Playwright MCP, and report results or blocked checks.

## Integration verification

Completed on `integration/app-navigation`. See [shared verification](../verification.md) for checks, browser workflows, review fixes and the notification recording limitation.
