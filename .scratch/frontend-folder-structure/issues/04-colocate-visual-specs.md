# 04: Colocate visual specs and baselines

**What to build:** Playwright component (visual-regression) specs and their screenshot baselines sit with the feature they cover. The generic all-stories spec and its baselines live in a shared visual folder under the source root. The component Playwright config's test directory and snapshot path template resolve baselines beside each spec, per project (desktop, phone), keeping file names unchanged. End-to-end specs stay in the top-level e2e folder.

**Blocked by:** 03.

**Status:** ready-for-agent

- [ ] Specs and baselines moved with `git mv`; baselines are byte-identical and names unchanged
- [ ] Playwright config discovers every spec and resolves each baseline path (run against Storybook locally; platform-only pixel differences are expected, since baselines are verified in the Linux container by CI)
- [ ] The README or other docs and scripts referencing the old tests path are updated
- [ ] No baseline is regenerated
