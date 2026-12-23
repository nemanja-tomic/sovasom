# 07: Update open grids across sessions

Status: ready-for-agent
Blocked by: 06

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 13, 15, 21–24

## What to build

Apply confirmed changes to favourites and shop menus immediately in every open request grid, including other colleagues’ signed-in sessions.

## Acceptance criteria

- [ ] Reordering, adding or removing a favourite, changing a menu item, changing availability or retiring an item updates connected grids without reopening them, manually refreshing or waiting for a routine poll.
- [ ] Keep items and coffee choices attached to stable identities. Preserve the active filter, expansion, current quantities, pending changes and keyboard focus where the control still exists. A tap must never switch to a different item because a card moved.
- [ ] Recompute the first six and remaining matches after each change. Keep unavailable saved lines removable and preserve saved prices. A menu change alone never submits a request.
- [ ] Recover the latest menu and favourites on reconnection. Discard stale updates. Enforce office access and keep private requests and runner-only shopping data out of menu updates.
- [ ] Test access, ordering and reconnection at the server boundary. Cover a live reorder during interaction in component tests, including focus, accessible names and pending quantities.
- [ ] Use independent Playwright browser contexts for a menu editor and a requester. Confirm the open grid changes immediately across sessions. Verify an in-progress selection stays on the intended item and the runner receives the correct quantity.
