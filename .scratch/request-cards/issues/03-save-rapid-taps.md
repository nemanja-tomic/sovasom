# 03: Save rapid taps together

Status: ready-for-agent
Blocked by: 02

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 8–11, 13, 25–28, 32

## What to build

Let people keep tapping while the request saves. Show every intended quantity immediately and send the latest request after the last tap.

## Acceptance criteria

- [ ] Use one trailing 300 ms debounce hook for the whole request. Quantity changes on different cards restart the same delay. Changing a coffee selector alone sends nothing.
- [ ] Update quantities and the estimate immediately. Show **Saving** while changes are outstanding. Skip a write if the intended request matches the confirmed one, including adding and removing the first item before submission.
- [ ] Allow one write at a time. Preserve later taps through refreshes and responses. Save remaining changes against the returned identity and revision once due. Never mark a newer pending change as sent or recreate a withdrawn request with a stale response.
- [ ] Send pending changes on in-app navigation and keep the outcome accessible on return. Never apply a pending change to a different run or account.
- [ ] Send outstanding changes on entering the final five seconds. Bypass the delay for subsequent taps in that window, including after a deadline change. Respect the server’s closing decision.
- [ ] Use controlled-clock component tests at 299 and 300 ms, across cards, during delayed responses, on navigation and at the five-second boundary. Verify observable writes, counts and status. Cover pending feedback in Storybook.
- [ ] Use Playwright to change several quantities, leave the grid and return. Verify that the runner sees the confirmed quantities exactly once.
