# 04: Undo the last tap

Status: ready-for-agent
Blocked by: 03

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 9, 10, 13, 16, 17, 25, 31, 32

## What to build

Let a requester reverse the last quantity tap, including a tap that withdrew the request. Keep the correction scoped to the original run, item and coffee choice.

## Acceptance criteria

- [ ] Offer one accessible **Undo** action for the latest quantity change on desktop and phone. Three additions followed by Undo leave two, even if the server received one combined save.
- [ ] Before a save, remove the last tap from the intended quantities. Skip a redundant write. During a save, preserve the correction through confirmation. After a save, send the correction against the confirmed state.
- [ ] Undo of the last removal restores one item if the run is open and the selection remains valid. After a confirmed withdrawal, use a new request identity. Never increase an unavailable selection.
- [ ] The next quantity change replaces the Undo target. Consuming Undo, a conflicting update, reload, closing or cancellation clears it. A late response cannot restore an expired action.
- [ ] Use a controlled clock and delayed responses to test each timing case, including both coffee choices. Cover visible and announced feedback in component stories and visual tests.
- [ ] In Playwright, undo an addition and a confirmed withdrawal. Verify the restored summary and runner contribution after a fresh read. Verify that the old request identity cannot modify the replacement.
