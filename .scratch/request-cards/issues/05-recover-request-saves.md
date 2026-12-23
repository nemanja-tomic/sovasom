# 05: Recover from failed or conflicting saves

Status: ready-for-agent
Blocked by: 03

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 13, 15, 26–32

## What to build

Show what the server accepted when a save fails, a response goes missing or another tab edits the request. Give the requester a safe way to recover while the run is open.

## Acceptance criteria

- [ ] Refresh the request, menu and run state after an ambiguous or rejected save. Show **Checking** when confirmation is unavailable. Keep the intended changes for comparison. Never repeat a tap automatically.
- [ ] If the server already accepted the intended result, acknowledge it once. Cover submission, edit and withdrawal, including a lost response to a successful save.
- [ ] On a mismatch, show the confirmed quantities and identify unsaved differences by item, choice and quantity. Keep failures visible on return after navigation. Invalidate any stale Undo target.
- [ ] Offer **Retry** only while the change remains valid and the run is accepting requests. Use the latest request identity and revision. Preserve unrelated concurrent edits and never silently overwrite a replacement request.
- [ ] When the server closes or cancels the run, stop writes, retries and corrections. Show the final confirmed outcome and identify changes that missed closing. An old screen cannot edit a later run.
- [ ] Test concurrent submissions, stale edits and withdrawals, exact-deadline races, early closing and cancellation through the backend HTTP boundary. Simulate lost responses, reconnection and failed refreshes in component tests. Add stories and visual coverage for recovery states.
- [ ] Use two Playwright tabs to exercise conflicting edits. Check the result against the runner’s shopping list. Verify the closed screen and the absence of duplicate contributions after recovery.
