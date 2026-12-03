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

## Testing

- Run Storybook tests, unit tests, and visual regression tests covering the affected components and workflows.
- Update component stories alongside behavior changes. Review visual differences before accepting updated regression baselines.
