# 01: Add `@/` alias and nesting-proof configs

**What to build:** Prepare the frontend toolchain for nested component folders without moving anything. Developers can import through a `@/` alias that resolves in TypeScript, Vite, Vitest and Storybook. Story, unit-test, coverage, lint and format globs match files at any depth. All existing checks behave exactly as before.

**Blocked by:** None (can start immediately).

**Status:** ready-for-agent

- [ ] `@/` alias resolves in type checking, Vite, Vitest and Storybook
- [ ] Story, test, coverage, ESLint and Prettier globs match nested folders
- [ ] Unit tests, `check-types`, ESLint, Prettier and the Storybook build pass with the same test and story counts as before
- [ ] Work is on the `frontend-folder-structure` branch
