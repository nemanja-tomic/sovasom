# Live shopping list on the active-run postcard

Status: ready-for-agent
Blocked by: None

## Problem Statement

After announcing a run, the runner sees only the closing time and countdown on Office runs. The shopping list becomes available only during Shopping, and only on the separate Runner's list screen. The runner cannot follow what colleagues are requesting while requests are open, and must switch screens to shop.

## Solution

Show the shopping list to the runner on the active-run postcard on Office runs for the whole active run. While requests are open, the list is read-only and refreshes with the existing shared-state refresh. During Shopping, the same list on the postcard carries the unavailable-quantity controls and Everything collected. The separate Runner's list screen is removed.

## User Stories

1. As a runner, I want to see the shopping list while requests are open, so that I can follow what colleagues are requesting.
2. As a runner, I want the list to update as colleagues submit, edit or withdraw requests, so that I see the current requests without reloading.
3. As a runner, I want to be told the list may change until requests close, so that I do not treat it as final.
4. As a runner, I want the list on the active-run postcard under my run actions, so that I do not need to switch screens.
5. As a runner, I want the list grouped by shop, item, coffee choice and identical note, with colleague contributions available, so that I can see who asked for what.
6. As a runner, I want an empty state before anyone submits, so that I know the list is working.
7. As a runner, I want to record unavailable quantities and mark everything collected on the same postcard during Shopping, so that one screen covers the whole run.
8. As a runner, I want unsaved unavailable quantities to survive background refreshes, so that I do not lose my input while shopping.
9. As a runner, I want to stay on Office runs after closing requests early, so that I continue from the same postcard.
10. As a colleague who is not the runner, I want other colleagues' requests to remain private to the runner, so that my request is not shown to the whole office.
11. As a runner with an old Runner's list link, I want to land on a useful screen, so that bookmarks and open tabs keep working.

## Implementation Decisions

- The runner, and only the runner, receives the consolidated shopping list for the active run in both Accepting requests and Shopping. Administrator status grants no access to it. Other members' responses never include it. Only submitted requests are included; drafts are not. The runner's own request is included.
- Grouping and contribution rules are unchanged: group by shop, item, coffee choice and identical note; never merge different notes or choices; preserve submitted snapshots.
- Extract a reusable shop-list component in the runs feature, used by the postcard. It has a read-only mode for Accepting requests (no unavailable or to-collect counts, no inputs) and an editable mode for Shopping (unavailable-quantity fields, per-line save, counts). It needs Storybook stories for both modes and the empty state.
- Postcard order for the runner during Accepting requests: status, closing time and countdown, run actions (change closing time, close requests now), shopping list, own request summary, cancellation.
- Postcard order for the runner during Shopping: status, shopping list, Everything collected, own request summary, cancellation.
- During Accepting requests the list shows "Requests still open — list may change until HH:MM" (Europe/Belgrade). With no submitted requests it shows the Shopping list heading and "No requests submitted yet." No per-shop empty lines. Changes since the last refresh are not highlighted.
- Shop headings and grouped lines with quantities and notes are always visible; colleague contributions are collapsed by default.
- Freshness uses the existing shared-state refresh: about every five seconds while visible, and on focus, reconnection and successful actions. No server-pushed channel is introduced.
- Unsaved unavailable quantities are kept as per-line visit drafts, survive background refreshes, and are cleared on successful save, explicit discard ("Discard unavailable quantity changes") or when the run ends.
- Closing requests early keeps the runner on Office runs. An empty run that is cancelled on closing still opens its terminal summary under the existing rules. Collection opens the run's terminal summary as before.
- Remove the Runner's list screen. Redirect `/runs/<id>/shopping` to Office runs, or to the run's terminal summary when that run has ended. Notification links (`/?run=<id>`) are unaffected.
- Supersedes these decisions in [Application navigation](../app-navigation/spec.md) and its [ticket 07](../app-navigation/issues/07-runner-shopping-workflow.md): moving full shopping lists off Office runs; the dedicated Runner's list screen; early closing opening the Runner's list; and unavailable-quantity recording and Everything collected living on the Runner's list. All other app-navigation decisions, including terminal-run privacy, stand.
- No storage schema change.

## Testing Decisions

- Backend HTTP tests: the runner receives the shopping list during Accepting requests and Shopping; non-runners and administrators who are not the runner do not; drafts and withdrawn requests are excluded; submissions, edits and withdrawals are reflected.
- Frontend unit tests and Storybook for the shop-list modes, empty state, open-requests notice, postcard ordering, draft preservation across refresh and discard.
- Full-stack Playwright with two users: a colleague submits, edits and withdraws while the runner's postcard updates; another colleague cannot see the list; early close continues on the postcard through unavailable quantities and collection; the legacy shopping URL redirects.
- Update existing consumers of the Runner's list link, route and screen in unit tests, stories and Playwright specs.

## Out of Scope

- Server-pushed real-time updates (SSE, WebSocket or database notifications).
- Showing the shopping list to colleagues other than the runner, or to administrators.
- Highlighting changes between refreshes.
- Changes to grouping, snapshot, lifecycle or notification rules.
