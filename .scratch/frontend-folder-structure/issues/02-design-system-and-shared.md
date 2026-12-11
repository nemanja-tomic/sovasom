# 02: Move design-system and shared code into component folders

**What to build:** Each design-system primitive (Button, Postcard, TextField) lives in its own folder with its stories. Tokens and SVG assets stay at the design-system root. App-wide helpers (API client, drafts hook, navigation) and small shared components (Brand, ScreenLink, with their stories) live in a shared folder, each component in its own folder. Consumers import them through the `@/` alias. Behaviour and rendering are unchanged.

**Blocked by:** 01.

**Status:** ready-for-agent

- [ ] Files moved with `git mv` only; no renames of components or exports; no barrel files
- [ ] All imports of moved code updated
- [ ] Unit tests, `check-types`, ESLint, Prettier and the Storybook build pass with the same test and story counts as before
