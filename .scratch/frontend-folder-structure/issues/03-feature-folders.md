# 03: Move feature components into feature folders

**What to build:** Feature components are grouped into feature folders, one folder per component holding its implementation, stories and unit tests:
- app: entry point, App, PushNotice
- auth: SignIn, PasswordSetup
- office: OfficeHome, ScreenMessage
- runs: AnnouncementScreen, RunsPanel, RunScreens, ShoppingScreen, VisitDrafts
- requests: RequestScreen, RequestPanel
- menus: Menus, MenuItemCard, MenuItemForm (find where the last two are actually implemented; only stories exist as top-level files)
- colleagues: Colleagues, ColleagueAction
- profile: Profile
- notifications: Notifications and the push helper

The entry HTML and test setup still resolve. Features import only from shared, design-system, or another feature when one genuinely composes the other. Behaviour and rendering are unchanged.

**Blocked by:** 02.

**Status:** ready-for-agent

- [ ] Files moved with `git mv` only; no renames or behaviour changes; no barrel files
- [ ] Imports use the `@/` alias; the app builds and the dev server starts
- [ ] Unit tests, `check-types`, ESLint, Prettier and the Storybook build pass with the same test and story counts as before
