# 01: Curate office favourites

Status: ready-for-agent
Blocked by: None

Parent: [Request coffee and bakery items in one tap](../spec.md)
Spec stories: 19–22

## What to build

Let office administrators and menu maintainers manage one ordered list of favourites in **Menus**. A colleague with either role can see the other’s saved changes on reopening Menus.

## Acceptance criteria

- [ ] Both roles can add, remove and reorder items across both shops. Show the occupied slots out of six. A coffee occupies one slot for both coffee choices.
- [ ] Persist zero to six distinct menu item identities in the chosen order. Reject duplicates, unknown items, retired items and oversized lists without partially changing the list.
- [ ] Check current membership and permissions on every write. Ordinary members can browse but cannot curate. Losing the last qualifying role revokes access even in an open session. Other permissions stay unchanged.
- [ ] Mark a temporarily unavailable favourite as unavailable and retain its place. Restore it in place when available. Retirement removes it from the list. Changes to a shop’s menu order leave curated order intact.
- [ ] Cover persistence, invalid updates, retirement and permission changes through backend HTTP tests. Add component tests, Storybook states and desktop and phone visual coverage for empty, partial, full and read-only views.
- [ ] Use Playwright with independent accounts to show an administrator and a menu maintainer editing the same list, then verify a member cannot change it. This ticket can run without the request grid.
