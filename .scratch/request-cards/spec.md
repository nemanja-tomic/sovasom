# Request coffee and bakery items in one tap

Status: ready-for-agent
Blocked by: None

## Problem Statement

Colleagues have to search a long dropdown, add each item to a draft and submit the whole request. Adding an item can look like success even though the runner still sees nothing. Changing a quantity requires another edit and save. A colleague who misses the last step before closing misses the run.

## Solution

Use the approved **Option A** grid on **Choose items** and **Edit request**. Show up to six items first, with office favourites at the front. One tap requests an item and keeps the grid open. Each card shows its price, coffee choice where applicable, and **− / quantity / +** controls.

Update quantities and the estimated total immediately. Save automatically after a short pause. Show when the server confirms the request and let the colleague undo the last tap.

## User Stories

### Choose and change items

1. As an office member, I want to open **Choose items** from today's run, so that I know which run receives my request.
2. As a requester, I want to see familiar items from both shops first, so that I can find my usual selection without scrolling through the full menu.
3. As a requester, I want to filter by shop and load the remaining items, so that I can find anything available.
4. As a requester, I want to see the coffee choice and price before tapping, so that I know what I am requesting.
5. As a requester, I want Specialty selected initially on each coffee card, so that I can request it in one tap.
6. As a requester, I want to switch one card to Blend, so that I can choose a different coffee without changing another card or a saved selection.
7. As a requester, I want my first tap to submit my request automatically, so that I cannot forget a final submission step.
8. As a requester, I want to keep adding items on the same screen, so that I can request coffee and breakfast together.
9. As a requester, I want adjacent minus and plus buttons on every card, so that I can correct quantities in place.
10. As a requester, I want separate quantities for Blend and Specialty, so that removing one leaves the other intact.
11. As a requester, I want to see my request and estimated total while browsing, so that I can check all my items even when a filter hides some cards.
12. As a phone user, I want to open the summary and return to my place in the grid, so that I can check my request on a small screen.
13. As a keyboard user, I want named controls, visible focus and announced save results, so that I can change quantities and verify the result.
14. As a requester, I want to return through **Edit request**, so that I can change the same request until closing.
15. As a requester, I want to reduce or remove a saved item that becomes unavailable, so that I can correct my request without losing other items.
16. As a requester, I want removing my last item to withdraw my request, so that the runner sees no remaining contribution from me.
17. As a requester, I want Undo to reverse one tap, so that I can recover from an accidental addition, removal or withdrawal.
18. As a runner, I want to request my own items through the same grid, so that my contribution follows the same rules.

### Manage office favourites

19. As an office administrator, I want to choose and reorder office favourites in **Menus**, so that the first cards reflect our office's preferences.
20. As a menu maintainer, I want to curate the same list, so that I can update it alongside the shop menus.
21. As an office member, I want to see available alternatives when favourites are missing, so that the first screen stays useful.
22. As a menu maintainer, I want a temporarily unavailable favourite to regain its place when it returns, so that I only curate it once.
23. As a requester, I want open grids to reflect menu changes immediately, so that I can act on current choices without reloading.
24. As a requester, I want my selections to stay attached to the correct items when cards move, so that a reorder cannot change my request.

### Know what the runner received

25. As a requester, I want every rapid tap to count, so that I can set a quantity without waiting between taps.
26. As a requester, I want to distinguish pending changes from confirmed quantities, so that I know what the runner can see.
27. As a requester, I want leaving the grid to trigger a save, so that opening another screen does not discard my last change.
28. As a requester, I want changes near closing sent immediately, so that the normal delay does not cost me the last seconds.
29. As a requester, I want to see which quantities failed to save, so that I can retry a valid change without duplicating an item.
30. As a requester using two tabs, I want to see the latest confirmed request after a conflict, so that an older edit cannot overwrite newer work.
31. As a requester, I want the final accepted quantities visible after closing, so that I can tell what made it onto the shopping list.
32. As a runner, I want my shopping list to reflect confirmed submissions, changes and withdrawals, so that I can rely on its totals.
33. As a colleague on a run already in progress at rollout, I want to finish with the existing controls, so that I can complete work I started.
34. As a colleague viewing a past run, I want existing notes and prices preserved on their original lines, so that the record remains accurate.

## Implementation Decisions

### Request screens and quantities

- Keep **Office runs → Today’s run → Choose items** and the existing submitted summary, **Edit request**, explicit withdrawal confirmation and run details. Keep the normal signed-in navigation and permissions.
- Use the same grid for first submission and edits. Keep the run identity, runner, accepting state and closing time visible. Never redirect after an automatic save or target a newer run.
- Follow the existing design system. Place the summary alongside the desktop grid and behind a compact, tappable summary on phones. Keep its quantities and total in sync with the cards.
- Tapping the item or **+** adds one. A coffee choice changes the displayed price and quantity without requesting anything. **−** removes one of the selected choice and disables at zero. Keep choice controls independent of the add action.
- Group repeated selections by stable item identity and coffee choice within one colleague's request for one run. Never use the card position as identity. Remove a line at zero. Withdraw a saved request when its last line disappears, without a second confirmation for that tap.
- Keep current quantity and line limits. The server prices new lines and preserves saved prices on retained lines. Update the estimate from the confirmed result. Keep unavailable saved lines in the summary with reduction and removal available.

### Office favourites and live updates

- Store one ordered, office-wide list of zero to six distinct menu items across both shops. Both coffee choices share a slot. Provide add, remove and reorder controls in **Menus**.
- Enforce both eligibility and permissions on the server. Either an office administrator or a menu maintainer may curate the list. This grants no additional rights to edit prices, manage colleagues or view requests.
- Show available favourites in curated order. Fill gaps by alternating the coffee shop and bakery in menu order, starting with the coffee shop. Skip duplicates and continue with the other shop if one runs out. Temporary picks never modify the curated list.
- Hide unavailable favourites while retaining their positions. Remove retired favourites from the list. Omit unavailable and retired items from new selections. Show an empty state when neither shop has available items.
- Default to **All**. Offer **Coffee shop** and **Bakery** filters. Show up to six matching items, then **Load more** reveals all remaining matches. Hide that control when all matches fit.
- Apply confirmed changes to every open grid immediately, including other colleagues' sessions. A manual refresh, reopening the grid or waiting for the next routine poll is insufficient. Preserve the current filter, expanded state, quantities and pending edits through reordering. Reconcile on reconnection.

### Automatic saving and Undo

Use a single debounce hook for the request. A tap changes the intended quantity immediately. Only the server can confirm what the runner receives.

| Event                           | Expected behaviour                                                                                                                                                              |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First quantity change           | Update the card, summary and estimate immediately. Show **Saving** and keep accepting taps.                                                                                     |
| Further quantity changes        | Restart one trailing 300 ms debounce for the entire request, including changes on different cards.                                                                              |
| Pause ends                      | Send the latest intended quantities once. Skip the write if they match the confirmed request.                                                                                   |
| In-app navigation               | Send pending changes before leaving the screen. Keep the result or failure accessible on return.                                                                                |
| Entering the final five seconds | Send pending changes immediately. Bypass the delay for every remaining change, respecting the current closing deadline.                                                         |
| Save in progress                | Allow one write at a time. Preserve later taps. After confirmation, use the returned request identity and revision for any remaining change.                                    |
| Save confirmed                  | Show **Sent** only when the server confirms the latest change. Show **Request withdrawn** after the server confirms removal of the last item.                                   |
| Undo                            | Reverse only the most recent quantity tap, even when several taps shared a save. Cancel an unnecessary pending write or save the correction against the latest confirmed state. |

Three rapid additions followed by Undo leave two items. Undo after removing the last item restores one while the run remains open and the selection is valid. The next change replaces the Undo target. A conflicting update, reload or closing clears it.

### Recovery, closing and rollout

- Use the existing request submission, revision-checked edit and withdrawal operations. Background refreshes and delayed responses must not erase newer local intent or recreate a withdrawn request.
- After a failed or ambiguous save, refresh the request, menu and run state. Show **Checking** while confirmation is unavailable. Never replay a tap blindly. If the server already accepted the intended result, acknowledge it once.
- On a mismatch, show the confirmed request and identify unsaved differences by item, coffee choice and quantity. Offer **Retry** only for valid changes while open. Base retries on the current revision and preserve unrelated edits from another tab.
- The server decides whether a change arrived before the deadline. On closing, early closure or cancellation, stop writes, retries and Undo. Show the confirmed outcome and identify any change that missed closing.
- Keep the runner's existing shopping list, grouping, privacy and unavailable-quantity workflow. Only confirmed contributions reach the list. Preserve existing reminders and run lifecycle rules.
- Apply the new experience from the next newly announced run. Keep the existing controls and line-note behaviour for any run already underway, including after reload. Preserve historical line notes, choices, prices and outcomes. New runs have no note input or request-wide note.

## Testing Decisions

Test outcomes through the existing boundaries. Assert what colleagues see, what the server accepts and what survives a fresh read. Avoid assertions about component internals, hook names or timer implementation.

- **Full-stack Playwright.** Extend the existing request, menu, run and history workflows against the frontend, backend and database. Use independent requester, runner and menu editor sessions. Verify navigation, both coffee choices, filtering, withdrawal, Undo, live reordering, role restrictions, runner totals and privacy. Exercise desktop and phone layouts.
- **Component tests with a controlled clock.** Extend request screen, request panel and menu tests. Observe displayed quantities, status and outgoing writes at 299 and 300 ms. Cover taps across cards, unchanged quantities, in-flight changes, navigation, entering the final five seconds, failure after acceptance, conflicting edits, retry and closing.
- **Backend HTTP and database tests.** Extend existing menu permission, request concurrency, price snapshot and exact-deadline tests. Verify ordered list persistence, duplicate and size rejection, role revocation, fallback order, retirement, saved unavailable items and stale revisions. Exercise an active run across rollout, a new run and retained historical notes.
- **Storybook and visual regression.** Cover empty, partial, full and expanded grids, independent coffee choices, mobile summary, unavailable lines, saving, checking, recovery, closed controls and both authorised menu roles. Check keyboard operation and accessible names after a live reorder.

## Out of Scope

- Automatic popularity calculations, personalised rankings and per-shop quotas.
- New note entry, note migration or a new runner-facing notes display.
- Changes to shopping-list access, pricing or run lifecycle rules.
- Shipping the prototype's alternate layouts, role switcher, fake clock or failure controls.

## Further Notes

The [interactive prototype](prototype/index.html) opens on **Option A**, the approved design. The [prototype guide](prototype/README.md) explains how to try simulated saves and share a menu between tabs in one browser. The application must support independent signed-in sessions.

For new runs, this specification replaces the previous draft, explicit submit and line-note workflow. The existing navigation and live shopping-list decisions continue to apply elsewhere.
