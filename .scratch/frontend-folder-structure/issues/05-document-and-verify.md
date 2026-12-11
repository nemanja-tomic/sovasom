# 05: Document the convention and run final verification

**What to build:** Future contributors and agents follow the new layout. `frontend/AGENTS.md` gains a short section: feature folders with a folder per component, colocated stories, unit tests and visual specs, no barrels, the `@/` alias, and import direction (features may use shared and design-system; cross-feature imports only for genuine composition). The whole change is verified end to end.

**Blocked by:** 03.

**Status:** ready-for-agent

- [ ] Convention section added to `frontend/AGENTS.md`
- [ ] Unit tests, `check-types`, ESLint, Prettier and the Storybook build pass; dev server and Storybook start
- [ ] `uv run --frozen python scripts/sonar-check.py scan` exits 0 on the spec branch
- [ ] Branch merged to `main` locally and cleaned up per the repository branching strategy, with the ticket and spec marked done once all tickets complete
