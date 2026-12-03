# 06: Separate request selection and editing

Status: ready-for-agent
Blocked by: 02 — [Separate run history and protect historical requests](02-run-history-and-personal-outcomes.md)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 9–11, 15–18, 26–27, 42–44, 48–49, 52–59

**What to build:** Let colleagues choose and edit request items on dedicated contextual screens, leaving their saved-request summary and permitted actions on Office runs. Preserve visit drafts and explain when the deadline or run state makes a draft uneditable.

## Acceptance criteria

- [ ] Choose items and Edit request open dedicated contextual screens with distinct URLs for the intended run and an Office runs link. Remove full request forms from the active-run overview while retaining the viewer's submitted-request summary and entry actions.
- [ ] Preserve existing shop grouping, coffee choices and defaults, quantities, optional notes, displayed prices, estimated totals, saved snapshots, menu-availability rules and revision conflicts.
- [ ] Successful submission, editing or withdrawal returns to Office runs with the updated own-request summary and confirmation. A failed operation retains eligible work and actionable feedback; a revisited screen must not duplicate submission.
- [ ] Unfinished request selections and edits survive navigation within the same signed-in visit, scoped to the correct account and run. Reuse established draft handling instead of persisting across refresh or into another visit.
- [ ] Clear request drafts after successful save, explicit discard, sign-out or session loss. Offer the supported unload warning before refresh/tab closure would discard unsaved changes.
- [ ] If the closing deadline passes, editing permission is lost or the run is cancelled, preserve permitted draft contents visibly with an explanation and a link to authoritative run state. Disable submission/editing/withdrawal according to existing rules.
- [ ] Never automatically submit or transfer a stale draft to a new run. A newly active run, browser Back or a refreshed menu must not rebind the draft or silently change saved request snapshots.
- [ ] If a run ends while the request screen is open, show the permitted terminal state and remove actions that no longer apply, while keeping any permitted blocked-draft contents understandable. Use ticket 02's own-outcome boundary.
- [ ] Direct loading, refresh, browser Back/Forward and sign-in return preserve the intended screen/run identity when permitted. Office-access revocation stops protected display and prevents account-to-account draft leakage.
- [ ] Extend existing full-stack Playwright request workflows for choosing, submitting, editing and withdrawing on separate screens, persisted results, menu changes and navigation drafts. Include two-colleague/controlled-deadline scenarios for stale edits, terminal transitions and a new active run.
- [ ] Extend focused request/application tests for externally visible draft, failure and phase-change behavior where they add useful coverage. Retain existing backend request validation, snapshots, authorization and race protections.
- [ ] Maintain stories and relevant Storybook/desktop/phone visual coverage for draft, submitted, editing, validation, conflict, locked, blocked-draft, terminal and access-loss states.
- [ ] Run applicable frontend formatting, lint, project type, unit, Storybook and visual checks; run backend Ruff and affected integration tests if backend behavior changes. Exercise request selection/edit/withdrawal and navigation/stale drafts in an isolated local application with Playwright MCP, and report results or blocked checks.
