# 06: Browse favourites and the full menu

Status: ready-for-agent
Blocked by: 01, 02

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 2, 3, 11–15, 21, 22, 24

## What to build

Show up to six available items when the grid opens. Let colleagues browse all remaining items and manage the whole request even when a selection is outside the current view.

## Acceptance criteria

- [ ] Start with **All**. Place available office favourites first in their curated order. Fill remaining slots in menu order, alternating the coffee shop and bakery starting with the coffee shop. Skip duplicates and continue with one shop when the other runs out.
- [ ] Keep temporary picks separate from stored favourites. Verify empty, partial and full lists, a single shop with stock, unavailable favourites returning to their positions, and retired items disappearing.
- [ ] Offer **Coffee shop** and **Bakery** filters. Show up to six matching items. **Load more** reveals all remaining matches once and disappears when none remain. Show a clear empty state when nothing is available.
- [ ] Filtering and expanding preserve choices, quantities and the full estimate. Keep saved unavailable items in the summary at their saved prices. Allow decreases and removal while preventing increases or new selections.
- [ ] Verify ordering, availability and saved-line restrictions through backend tests. Cover empty, filtered, expanded and unavailable states in component tests, Storybook and phone and desktop visual checks.
- [ ] In Playwright, curate a list, open the grid, request an item beyond the first six and change filters. Confirm that a saved item made unavailable can still be reduced or removed after reopening the grid.
