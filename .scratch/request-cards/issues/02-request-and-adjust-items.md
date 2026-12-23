# 02: Request and adjust items on cards

Status: ready-for-agent
Blocked by: None

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 1, 4–14, 16, 18, 26, 32

## What to build

Let a colleague, including the runner, submit and edit one request from the Option A grid. Start with the available shop menus in their existing order. Ticket 06 adds the curated first six and browsing controls.

## Acceptance criteria

- [ ] Exercise the new flow in tests without enabling it for ordinary runs before ticket 08. Keep the current request flow available. Use Option A in the [interactive prototype](../prototype/index.html) as the visual reference.
- [ ] Open the same grid from **Choose items** and **Edit request**. Show the run, runner, accepting state and closing time. Keep the grid open after a save and retain the original run identity.
- [ ] Show the price before adding. Default each coffee to Specialty. Switching one card to Blend changes that card’s price and displayed quantity without changing the request.
- [ ] Tap the item or **+** to add one. Group by item identity and coffee choice. Keep adjacent **− / quantity / +** controls, disable minus at zero and remove a line at zero. Respect existing quantity and line limits.
- [ ] Submit the first selection automatically and edit the same request thereafter. Show pending and confirmed states. Use server prices for new lines and retain saved prices for existing lines. Never display a rejected change as sent.
- [ ] Removing the last item withdraws the saved request without a second prompt. Keep the separate **Withdraw request** confirmation on Office runs. Returning after withdrawal allows a new request.
- [ ] Synchronise card counts, the desktop summary, the phone summary and the estimated total. Closing the phone summary restores the browsing position. Give controls accessible names, visible focus and announced results.
- [ ] Cover card states and totals with component tests, stories and visual checks. Verify pricing, choice and identity through request HTTP tests. In full-stack Playwright, add both choices and a bakery item, edit and withdraw. Verify the runner’s confirmed totals and another member’s privacy.
