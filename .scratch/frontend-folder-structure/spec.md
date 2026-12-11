# Frontend folder structure

Status: ready-for-agent

## Problem Statement

The frontend source folder is flat: about twenty components, hooks and helpers sit side by side, so it is hard to see which files belong together or which feature owns a component. Visual-regression specs and their screenshot baselines live in a separate top-level tests folder, away from the components they cover. A developer changing one component must hunt across several places for its stories, unit tests, visual specs and baselines.

## Solution

Reorganise the frontend into feature folders (the industry-recognised "package by feature" pattern with colocated tests). Each feature has a folder per component or larger module, and each component folder holds everything related to it: implementation, stories, unit tests and, where applicable, visual specs and baselines. Generic design-system primitives and tokens stay in their own folder. App-wide helpers live in a shared folder. End-to-end specs stay where they are because they span features. The change is a pure move: no behaviour, rendering or dependency changes.

## User Stories

1. As a developer, I want each component in its own folder, so that I can find everything about it in one place.
2. As a developer, I want a component's stories next to its implementation, so that I update them together.
3. As a developer, I want a component's unit tests next to its implementation, so that I see missing coverage at a glance.
4. As a developer, I want visual-regression specs and baselines in the feature folder they cover, so that I review screenshot changes next to the code change.
5. As a developer, I want components grouped by feature (runs, requests, menus, colleagues, profile, notifications, auth, office, app), so that I can reason about the domain from the folder tree.
6. As a developer, I want design-system tokens and generic primitives (Button, Postcard, TextField, SVG assets) kept in a separate folder, so that reusable building blocks are not mixed with feature code.
7. As a developer, I want each design-system component in its own folder with its stories, so that it follows the same pattern as features.
8. As a developer, I want app-wide helpers (API client, drafts hook, navigation, Brand, ScreenLink) in a shared folder, so that features have one obvious place to import common code.
9. As a developer, I want direct imports through a `@/` alias, so that I avoid long relative paths and barrel files.
10. As a developer, I want no barrel files, so that tree-shaking and dev-server speed stay unaffected.
11. As a developer, I want end-to-end specs to remain in a top-level e2e folder, so that cross-feature workflows have a neutral home.
12. As a developer, I want the generic all-stories visual spec in a shared location, so that it is not attributed to one feature.
13. As a developer, I want existing screenshot baselines moved with their history intact and names unchanged, so that CI comparisons keep passing without regeneration.
14. As a developer, I want the move to be one mechanical commit with no behaviour changes, so that review is quick and `git blame` stays useful.
15. As an agent, I want the folder convention written in `frontend/AGENTS.md`, so that new code follows it.
16. As a reviewer, I want features to import from shared and design-system code and only from other features when one genuinely composes the other, so that dependencies stay understandable.
17. As a maintainer, I want Storybook, Vitest, Playwright, ESLint, TypeScript and coverage configs to recognise the new layout, so that every existing check still discovers its files.

## Implementation Decisions

- Feature layout, with a folder per component inside each feature:
  - app: entry point, App, PushNotice
  - auth: SignIn, PasswordSetup
  - office: OfficeHome, ScreenMessage
  - runs: AnnouncementScreen, RunsPanel, RunScreens, ShoppingScreen, VisitDrafts
  - requests: RequestScreen, RequestPanel
  - menus: Menus, MenuItemCard, MenuItemForm (check where the last two are implemented, since they are story-only files today)
  - colleagues: Colleagues, ColleagueAction
  - profile: Profile
  - notifications: Notifications and the push helper
- Shared folder: API client, drafts hook, navigation, Brand, ScreenLink. These are plain React hooks and helpers; the app uses no state-management library, so there are no store files to place.
- Design-system folder keeps tokens, SVG assets and a folder per primitive (Button, Postcard, TextField) with stories.
- Test setup file stays at the source root.
- Add a `@/` path alias to the TypeScript and Vite configs. Use direct imports; do not add index barrels.
- Playwright component specs move into their feature folders. Update the component Playwright config's test directory and snapshot path template so baselines resolve beside each spec, in a per-project screenshots folder, keeping baseline file names unchanged. The generic all-stories spec and its baselines live in a shared visual folder under the source root.
- End-to-end specs and their helper stay in the top-level e2e folder.
- Update every config that references the old paths: Storybook story globs, Vitest include and coverage globs, TypeScript includes, Playwright test directories, ESLint and Prettier ignores, and any scripts or workflows that reference them.
- Add a short convention section to `frontend/AGENTS.md`: feature folders, colocated tests, no barrels, `@/` alias, and import direction (features may use shared and design-system; cross-feature imports only for genuine composition). No ESLint boundary rule is added.
- Move files with `git mv` only. No renames of components or exports, no behaviour or style changes.
- No ADR and no glossary change; this is not domain vocabulary.
- Work on a branch named `frontend-folder-structure`, merged per the repository branching strategy.

## Testing Decisions

- The single seam is the existing test suites run unchanged: a good check asserts external behaviour only, so no test is rewritten except for import paths and file locations.
- Run unit tests, `check-types`, ESLint, Prettier and a Storybook build. Confirm Vitest and Storybook discover the same number of tests and stories as before the move.
- Visual comparison cannot run locally, because baselines are only updated and verified in the pinned Linux container; CI verifies it. Baselines must be byte-identical after the move.
- Run the Playwright component specs against Storybook where practical, to confirm that snapshot paths resolve (comparison failures from platform differences are expected locally).
- Prior art: existing colocated unit tests and stories, and the existing Playwright component configuration.

## Out of Scope

- Behaviour, styling or API changes.
- Renaming components or changing exports.
- Moving e2e specs.
- Introducing state management, barrels, an ESLint boundary rule, or an ADR.
- Regenerating screenshot baselines.
- Backend changes.

## Further Notes

- Run `uv run --frozen python scripts/sonar-check.py scan` on the spec branch before marking the ticket done.
- Browser verification of user-facing workflows is not needed: nothing user-facing changes. Smoke-check that the dev server and Storybook start.
- The move is small enough for one implementation ticket; none has been created yet.
