# Open a request from Today’s run

Status: ready-for-agent
Blocked by: None

## Problem Statement

On Office runs, colleagues can see a run accepting requests and still struggle to start a request. Tapping the title, runner’s name, countdown or request summary does nothing. They have to find the small **Choose items** or **Edit request** link inside the card, sometimes below a runner’s shopping list.

## Solution

Make every non-interactive part of the **Today’s run** card open the colleague’s own request while the run accepts requests. Keep the visible link so colleagues can see where the card leads. Opening the card never submits or changes a request.

| What the colleague sees | What a click or tap on the card background does |
| --- | --- |
| **Choose items** | Opens item selection for this run |
| **Edit request** | Opens the colleague’s submitted request for editing |
| A closing time form, cancellation or withdrawal confirmation, or an action in progress | Keeps the colleague on the card until the interaction ends |
| Neither request link is available | Leaves the screen unchanged |

The last two rules take precedence over the first two. Buttons, fields, links and expandable controls keep their own behavior.

## User Stories

1. As an office member, I want to click the run title to choose items, so that I can start a request without searching for a link.
2. As a phone user, I want to tap the runner’s name, countdown, request summary or surrounding space, so that I can open the request with one hand.
3. As a colleague with a submitted request, I want the card to open **Edit request**, so that I can change my existing selection.
4. As a colleague who withdrew a request, I want the card to open **Choose items** again while requests are open, so that I can start over.
5. As a colleague returning to Office runs, I want the card to follow the current request link after a refresh or a new run, so that I always work on the right request.
6. As a runner, I want to open my own request from the card, so that I can choose items alongside my colleagues.
7. As a runner, I want to expand shopping list contributions and use run controls independently, so that reviewing the list or changing the deadline keeps me on the card.
8. As an office administrator, I want to open my request and manage cancellation separately, so that each action has a predictable result.
9. As a colleague confirming a withdrawal, I want taps outside the controls to leave the confirmation in place, so that I can finish my decision.
10. As a colleague awaiting an action result, I want incidental clicks to leave me on the card, so that I can see whether the action succeeded.
11. As an office member, I want the card to stop offering request navigation at the closing deadline, so that I do not open an expired request screen while waiting for a refresh.
12. As a mouse user, I want a pointer and hover feedback when the card can open my request, so that I can tell where to click.
13. As a keyboard user, I want one clearly focused request link that opens with Enter, so that I can reach the next control without tabbing through duplicate links.
14. As a screen reader user, I want the existing link name and the card’s heading to remain distinct, so that I can identify both the run and the available action.
15. As a browser user, I want to open the request in another tab or return with Back, so that I can keep my place on Office runs.

## Implementation Decisions

- In the request summary, use the existing **Choose items** or **Edit request** ScreenLink as the sole source of the destination. Preserve its accessible name, current run identifier and normal browser behavior.
- In RunsPanel, expand that link across the accepting run’s card using a CSS pseudo-element. Scope the styling to this card. Keep the shared Postcard component and its heading semantics unchanged.
- Keep independent controls above the expanded link. A single activation must trigger only the intended action. Preserve modified clicks, middle-click and the native link context menu.
- Suspend the expanded area during deadline editing, cancellation or withdrawal confirmation, and pending run or request actions. Preserve existing explicit controls. Resume only when the interaction ends and the current request link is available.
- Follow the existing deadline and request availability checks. If initial loading, an error or a refresh leaves no request link, remove the expanded area and its visual cues. Routine background polling alone does not suspend navigation.
- Show hover and pointer feedback only over the enabled link area. Give the link a visible keyboard focus indicator without adding a tab stop.

## Testing Decisions

- Use the existing Playwright Office runs and request workflows as the primary test. Exercise the rendered card against a disposable installation with synthetic accounts. Assert the resulting screen, run identity and observable actions. Avoid assertions about CSS selectors, internal state or event handlers.
- Extend the existing colleague and runner scenarios. Click the title, runner, countdown, summary and padding, and tap on a phone viewport. Cover both destinations, Back, keyboard activation, one request tab stop and opening a new tab. Verify that navigation alone never changes a request.
- Extend existing run management scenarios to exercise deadline editing, shopping list disclosure, administrator cancellation and withdrawal. Check that controls act independently and background clicks leave open confirmations and pending actions intact.
- Build on RunsPanel and RequestPanel component tests for deadline expiry before polling, initial loading, failed and completed actions, withdrawal, replacement runs and transition to Shopping. Verify the current link or its absence. Use browser tests to establish which physical areas activate it.
- Extend existing Storybook stories and visual checks for office members, runners and administrators. Review hover, keyboard focus and suspended states, including a card with a shopping list. Confirm the empty and Shopping states remain unchanged.

## Out of Scope

The change does not redesign item selection, alter request submission or draft handling, change run permissions or modify backend APIs or storage. Shopping, collected and cancelled runs, Run history, read-only run details and the no-active-run card retain their existing navigation.

## Further Notes

Playwright reproduced the original issue with the current React components and synthetic data. Clicking the title, runner, countdown label and request heading left the browser on Office runs. Clicking **Choose items** opened item selection. The full stack was unavailable during reproduction because Docker was offline.

The existing implementation ticket covers this frontend change. It can proceed independently of the separate work on item cards.
