# 01: Make the open run card clickable

Status: done
Blocked by: None

## What to build

On Office runs, let colleagues click or tap any non-interactive part of **Today’s run** to follow their visible **Choose items** or **Edit request** link while the run accepts requests. Keep the link visible and the card’s other controls independent. Opening the card must never submit or change a request.

## Acceptance criteria

- [x] Clicking the title, runner’s name, countdown, request summary or padding opens **Choose items** once for the current run when the colleague has no submitted request. Tapping works the same way on a phone.
- [x] A colleague with a submitted request opens **Edit request** for their own request. After withdrawal, the card opens **Choose items** again if requests are still open.
- [x] After a refresh or replacement run, the destination matches the current visible request link. Background polling alone does not interrupt navigation.
- [x] Runners and office administrators can open their own requests. Buttons, fields, other links and shopping list disclosures perform only their own actions.
- [x] Clicking the card background during closing time edits, cancellation or withdrawal confirmation, or a pending action leaves the interaction intact. Navigation resumes after success, failure or dismissal only when the interaction has ended and a request link is available.
- [x] The expanded area stops working at the closing deadline, even before the next refresh. It stays inactive whenever neither request link is available, including initial loading or an error that prevents the link from appearing.
- [x] A pointer and hover feedback identify the enabled area. Neither appears on the inactive background.
- [x] The run heading and request link retain distinct accessible names. The request destination has one tab stop, visible keyboard focus and Enter activation.
- [x] Cmd/Ctrl-click, middle-click, the browser’s link context menu and Back work as they do for the visible link.
- [x] Shopping, Run history, run details and the no-active-run state retain their existing behavior.

## Verification

- [x] Extend the existing Office runs and request Playwright scenarios. Reproduce the original missed click before the fix, then verify both destinations, the run identity, touch, keyboard, new-tab behavior, Back and independent controls with disposable accounts. Repeat the reported scenario in Playwright MCP.
- [x] Extend component tests for deadline expiry, pending and failed actions, withdrawal, refresh and replacement runs. Check observable behavior and link availability.
- [x] Update Storybook stories for colleagues, runners and administrators. Review visual differences for enabled, hovered, focused and suspended states, including a runner’s shopping list.
- [x] Pass frontend formatting, lint, type checks and affected unit, Storybook, visual and end-to-end tests.

## Comments

The developer waived the local Sonar gate for this ticket only. The scan stopped before analysis because SONAR_TOKEN was unavailable.
