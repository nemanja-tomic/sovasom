# 02: Separate run history and protect historical requests

Status: ready-for-agent
Blocked by: 01 — [Introduce navigation and the Menus screen](01-navigation-and-menus.md)

Parent: [Application navigation and administrator-only run history](../spec.md)
Spec stories: 3–4, 25–35, 44–45, 47–48, 59

**What to build:** Move Run history onto an administrator-only screen, with dedicated run details. Preserve completion links for other current office members by showing run-summary metadata and only their own request and outcomes. Make the restriction hold in server responses as well as navigation.

## Acceptance criteria

- [ ] Run history appears in persistent navigation only for office administrators and is removed from the Office runs overview for everyone.
- [ ] Administrators see the latest ten collected or cancelled summaries and can Load more using the existing pagination behavior. Empty, loading, failure and retry states are usable.
- [ ] Selecting a history summary opens a distinct run-details URL with full retained request details and outcomes for an administrator. Direct loading, refresh and browser Back/Forward preserve the selected run.
- [ ] Non-administrators cannot browse or enumerate history through the history screen or direct history reads. The server enforces this boundary independently of frontend visibility.
- [ ] A current office member opening a known ended-run link sees run-summary metadata and only their own request, including collected/unavailable outcomes. If they have no saved request, show that absence clearly without substituting another person's request.
- [ ] A former runner without administrator permission has the same historical restriction as any other non-administrator. Active-run visibility and runner access during Shopping retain their existing rules.
- [ ] Filter every terminal-run response surface that can expose other colleagues' purchases, including run details, request reads, lifecycle responses and shared payloads. Non-administrator responses exclude other colleagues' lines, notes, prices, unavailable quantities and consolidated shopping/contribution data; full data must not be fetched and merely hidden.
- [ ] Existing notification links and the legacy run query parameter reach the appropriate run view using authoritative state and current access. An ended-run link still identifies that run when another run is active.
- [ ] Run details handle an active-to-terminal transition without leaving unauthorized shopping or contribution data on screen. Every contextual details screen offers Office runs and follows normal browser history.
- [ ] On administrator-role loss, remove history access and stop displaying or retaining the previously privileged view. Session or office-membership loss follows existing access-denial flows, including pending refresh responses.
- [ ] Missing or forbidden run destinations explain the problem and offer Office runs without exposing protected historical data.
- [ ] Extend existing backend HTTP integration tests using controlled time and isolated PostgreSQL to prove history denial, administrator access, own-outcome filtering, no-request behavior and former-runner restrictions. Use distinguishable requests from multiple synthetic colleagues and assert sensitive fields are absent from unauthorized responses.
- [ ] Extend full-stack Playwright run and notification workflows for administrator browsing, pagination, own completion links, legacy links, direct forbidden requests, role loss and opening an ended run while a different run is active. Update older tests that assumed all-member history.
- [ ] Maintain relevant run-details/history stories, component tests and desktop/phone visual coverage, including restricted, no-request, cancelled, collected and access-loss states.
- [ ] Run applicable frontend formatting, lint, type, unit, Storybook and visual checks plus backend Ruff and affected integration tests. Exercise history, direct completion links and role-specific outcomes in an isolated local application with Playwright MCP, and report results or blocked checks.
