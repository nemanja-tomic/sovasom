# Frontend

This guidance supplements the root `AGENTS.md` for the frontend project and frontend-related configuration elsewhere in the repository.

## Agent skills

- Use `vercel-react-best-practices` (`.agents/skills/vercel-react-best-practices/SKILL.md`) when writing, reviewing, or refactoring React code.
- Use `web-design-guidelines` (`.agents/skills/web-design-guidelines/SKILL.md`) when reviewing UI, UX, or accessibility.

## Development tools

- Use Prettier for frontend formatting, ESLint for frontend linting, and a `check-types` script for TypeScript type checking.
- Run all three checks before completing frontend work, even when no commit is being made.

## Versions and dependencies

- Pin all direct runtime and development dependencies to exact versions without ranges in frontend package manifests.
- Commit the frontend package manager's lockfile to pin transitive dependencies.

## Design system

Build the frontend from the project's design system. Reuse its components, tokens, and patterns; extend the design system when a reusable component is needed.

Maintain Storybook stories for every frontend component, including its relevant states and variants.

## Folder structure

- Group source under `src/` by feature, with a folder per component. Keep the component's stories, unit tests, visual specs and screenshot baselines in that folder.
- Put app-wide helpers in `src/shared/` and design-system tokens and primitives in `src/design-system/`.
- Import directly through the `@/` alias, never through barrel files.
- Features import from `shared` and `design-system`. Import from another feature only when one genuinely composes the other.
- Keep end-to-end specs in the top-level `e2e/` folder.

## Testing

- Run Storybook tests, unit tests, and visual regression tests covering the affected components and workflows.
- Update component stories alongside behavior changes. Review visual differences before accepting updated regression baselines.
- When changing a user-facing workflow, update and run the affected Playwright scenarios. Prefer accessible role and name locators when they identify the control clearly. Add a `data-testid` when the test needs a stable identifier and an accessible locator would be ambiguous or brittle. Treat existing test IDs as test contracts. Update their consumers in the same change when an ID is renamed, removed, or moved to another screen.
