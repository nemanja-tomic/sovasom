# 02: Move shopping onto the active-run postcard

Status: ready-for-agent
Blocked by: 01 — [Show the live shopping list while requests are open](01-live-list-while-accepting.md)

Parent: [Live shopping list on the active-run postcard](../spec.md)
Spec stories: 7–9, 11

**What to build:** During Shopping, keep the shopping list on the runner's active-run postcard with unavailable-quantity recording and Everything collected, then remove the separate Runner's list screen.

## Acceptance criteria

- [ ] The shop-list component gains an editable mode: unavailable and to-collect counts, per-line unavailable-quantity fields with existing validation, and per-line save using authoritative revisions.
- [ ] On the runner's postcard during Shopping, the order is: status, shopping list, Everything collected, own request summary, cancellation.
- [ ] Unsaved unavailable quantities are per-line visit drafts that survive background refreshes. "Discard unavailable quantity changes" clears them; successful save clears that line; drafts are cleared silently when the run ends.
- [ ] Closing requests early keeps the runner on Office runs, which shows the Shopping postcard. An empty run cancelled on closing still opens its terminal summary.
- [ ] Everything collected opens the run's terminal summary, as before. Administrators who are not the runner get no shopping actions.
- [ ] Remove the Runner's list screen, its route matching and the Runner's list link. `/runs/<id>/shopping` redirects to Office runs, or to the run's terminal summary when that run has ended.
- [ ] Pending, stale-revision, offline and retry states stay usable; a failed write never appears successful.
- [ ] Update every consumer of the removed screen, route and link: unit tests, stories, visual baselines and Playwright specs. Treat changed test IDs as contracts and update their consumers in this change.
- [ ] Playwright covers early close, unavailable quantities, collection and slot release on the postcard, empty-run closing, concurrent cancellation and the legacy URL redirect.
- [ ] Run frontend formatting, lint, type, unit, Storybook and visual checks; backend Ruff and affected tests if backend changes. Exercise the workflow with synthetic data via Playwright MCP and report results.

## Comments
