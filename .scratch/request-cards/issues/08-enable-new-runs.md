# 08: Switch over on the next new run

Status: ready-for-agent
Blocked by: 04, 05, 07

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 1, 7, 14, 17, 18, 23–34

## What to build

Enable the completed Option A experience for runs announced after rollout. Keep the existing workflow for any run already underway and preserve historical requests.

## Acceptance criteria

- [ ] Use a durable distinction between pre-rollout and new runs. All colleagues see the same behaviour for a given run across navigation, reloads, clients and later deployments. A run already accepting requests or in Shopping finishes under its original rules.
- [ ] Keep existing controls, drafts and line notes for an active legacy run. Preserve historical quantities, choices, notes, saved prices, unavailable quantities, outcomes and access rules. Never move old notes onto a whole request.
- [ ] For new runs, use the same grid for choosing and editing. Omit notes, draft submission and a separate save step. Keep explicit withdrawal confirmation on the overview and single-tap removal on the grid. Exclude prototype-only variants, role switching and simulation controls.
- [ ] Verify the combined flow with live reordering during rapid taps, Undo around withdrawal, retry after a conflict and a closing deadline during a pending change. No stale retry or Undo may change a closed or replacement run.
- [ ] Preserve runner self-requests, shopping-list grouping, confirmed totals, privacy, reminders and existing run transitions. Show final outcomes after closing.
- [ ] Test the rollout against a database with historical requests and a run in progress. Cover a fresh installation, both sides of the switch, reloading, and the next announced run through backend and component tests.
- [ ] Run the affected Playwright journeys on desktop and phone with separate requester, editor and runner sessions. Update relevant stories, unit tests and visual baselines after reviewing differences. Verify the legacy run and its history alongside the new workflow.
