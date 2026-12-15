# 01: Show the live shopping list while requests are open

Status: ready-for-agent
Blocked by: None

Parent: [Live shopping list on the active-run postcard](../spec.md)
Spec stories: 1–6, 10

**What to build:** While requests are open, show the runner a read-only, refreshing shopping list on the active-run postcard on Office runs. Extract the reusable shop-list component that ticket 02 extends for Shopping.

## Acceptance criteria

- [ ] The active-run response includes the consolidated shopping list for the runner during Accepting requests as well as Shopping. Non-runners, including administrators who are not the runner, never receive it.
- [ ] Only submitted requests appear; submissions, edits and withdrawals are reflected on the next refresh. Grouping, contribution and snapshot rules are unchanged.
- [ ] A reusable shop-list component in the runs feature renders the read-only mode: shop headings, grouped lines with quantities, coffee choice and notes, collapsed colleague contributions, and no unavailable/to-collect counts or inputs.
- [ ] On the runner's postcard during Accepting requests, the list sits below the run actions and above the runner's own request summary.
- [ ] The list shows "Requests still open — list may change until HH:MM" in Europe/Belgrade time. With no submitted requests it shows the Shopping list heading and "No requests submitted yet."
- [ ] The list refreshes with the existing shared-state refresh (about five seconds while visible, focus, reconnection, successful actions). No new real-time channel.
- [ ] The Shopping phase and the Runner's list screen behave as before in this ticket.
- [ ] Backend HTTP tests cover runner access in both phases, denial for non-runners and administrators, and exclusion of drafts and withdrawn requests.
- [ ] Storybook stories and unit tests cover the read-only mode, empty state, open-requests notice and postcard placement, including phone and desktop visual coverage.
- [ ] A two-user Playwright scenario shows a colleague submitting, editing and withdrawing while the runner's postcard updates, and a non-runner not seeing the list.
- [ ] Run frontend formatting, lint, type, unit, Storybook and visual checks; backend Ruff and affected tests. Exercise the workflow with synthetic data via Playwright MCP and report results.

## Comments
