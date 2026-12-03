# Application navigation and administrator-only run history

Status: done
Blocked by: None

## Problem Statement

The signed-in application puts every feature on the home screen. Colleagues must scroll through run actions, requests, menus and account settings, while office administrators also see colleague management. There is no navigation or screen-specific address, despite the accepted prototype separating the main workflows.

The user wants meaningful navigation and dedicated screens. They also want run history moved off the home screen and made available only to office administrators, while preserving each colleague's access to their own completion outcome.

## Solution

Keep the approved Postcard Club design and introduce persistent destinations for Office runs, Menus and Account, plus administrator-only Run history and Colleagues. Use a horizontal navigation bar beneath the desktop header and a compact two-column navigation grid on phones. Highlight the current destination.

Office runs becomes an overview of the active run, the viewer's submitted-request summary and the actions available to them. Announcing a run, choosing or editing request items, viewing the runner's shopping list and viewing run details become separate contextual screens.

Every screen has a distinct URL. Browser navigation, refresh, bookmarks, sign-in return paths and existing notification links work with the current authoritative run state and the viewer's current permissions. Preserve unfinished non-credential forms during navigation within a signed-in visit.

## User Stories

1. As an office member, I want meaningful navigation destinations, so that I can find a task without scrolling through every feature.
2. As an office member, I want Office runs, Menus and Account in persistent navigation, so that the everyday areas are always easy to reach.
3. As an office administrator, I want Run history and Colleagues in my navigation, so that I can reach the areas reserved for my role.
4. As an office member without administrator permission, I want navigation to show my permitted destinations, so that unavailable administration areas do not distract me.
5. As a desktop user, I want horizontal navigation beneath the header, so that I can move between screens quickly.
6. As a phone user, I want a compact two-column navigation grid, so that destinations remain visible on a narrow screen.
7. As an office member, I want the current destination highlighted, so that I know where I am.
8. As an office member, I want the existing visual design carried across the screens, so that the application feels consistent with the accepted prototype.
9. As an office member, I want Office runs to focus on the active run, so that I can understand what is happening now.
10. As an office member, I want my submitted-request summary on Office runs, so that I can check what I asked for.
11. As an office member, I want actions appropriate to my role and the run's phase, so that I can see what I can do next.
12. As an office member, I want an empty state that leads to announcing a run, so that I can start the next trip.
13. As an office member, I want to announce a run on its own screen, so that the announcement form has a clear purpose.
14. As a runner, I want a successful announcement to return to Office runs with the new active run, so that I can confirm it started.
15. As an office member, I want to choose items on a dedicated screen, so that I can focus on preparing my request.
16. As an office member, I want to edit my request on a dedicated screen, so that changes do not compete with unrelated home-screen content.
17. As an office member, I want submission, editing and withdrawal to return to Office runs with my updated summary, so that I can verify the result.
18. As an office member, I want the existing coffee choices, quantities, notes, prices and saved-request rules preserved, so that moving screens does not change my request.
19. As a runner, I want deadline changes and early closing on the active-run overview, so that I can manage the request window in context.
20. As a runner, I want early closing to open the Runner's list, so that I can move directly into shopping.
21. As a runner, I want a dedicated shopping-list screen during Shopping, so that I can focus on collecting the requested items.
22. As a runner, I want to record unavailable quantities on the Runner's list, so that outcomes remain attached to the correct contributions.
23. As a runner, I want Everything collected on the Runner's list, so that I can finish the run from the shopping workflow.
24. As a runner or office administrator, I want cancellation on the active-run overview with the existing confirmation and optional reason, so that I can end a run when necessary.
25. As a runner or office administrator, I want collection or cancellation to open the run's terminal summary, so that I can confirm the result.
26. As an office member, I want a contextual screen to show the terminal state if the run ends while I am there, so that I do not act on an obsolete run.
27. As an office member, I want run screens to link back to Office runs, so that I have a predictable way back to the overview.
28. As an office administrator, I want Run history on a separate screen, so that past runs do not clutter the active-run overview.
29. As an office administrator, I want the latest ten collected or cancelled summaries with Load more, so that I can inspect retained history progressively.
30. As an office administrator, I want a history summary to open dedicated run details, so that I can inspect retained requests and outcomes.
31. As an office administrator, I want history restrictions enforced by the server, so that direct requests cannot bypass navigation permissions.
32. As an office member without administrator permission, I want a completion link to show the run summary and my own request and outcomes, so that I can learn what was collected or unavailable.
33. As an office member, I want other colleagues' past requests excluded from non-administrator responses, so that historical request privacy holds beyond the visible screen.
34. As a runner without administrator permission, I want the same historical privacy boundary after the run ends, so that runner status does not become history access.
35. As an office member with no saved request for an ended run, I want a permitted run-summary view to handle that absence clearly, so that a link does not show someone else's request.
36. As an office member, I want shop-menu browsing on Menus, so that I can inspect offerings independently of an active request.
37. As a menu maintainer, I want existing menu maintenance on Menus, so that moving screens preserves my responsibilities.
38. As an office member, I want profile, password and notification settings grouped under Account, so that personal settings are easy to find.
39. As an office administrator, I want existing colleague and permission management on Colleagues, so that administration has a dedicated place.
40. As an office member, I want ordinary successful menu, account and colleague edits to stay on their current screen with confirmation, so that I can continue the task.
41. As an account holder, I want credential changes, departure and session revocation to retain their existing security behavior, so that navigation does not weaken account protection.
42. As an office member, I want each screen to have its own URL, so that I can refresh, bookmark or share the intended destination.
43. As an office member, I want browser Back and Forward to follow my browsing history, so that navigation behaves as expected.
44. As an office member, I want direct run links to load current state, so that a link remains useful after the run closes, is collected or is cancelled.
45. As an office member, I want existing notification links to keep working, so that notifications already delivered still lead somewhere useful.
46. As a signed-out account holder, I want sign-in to return me to my requested screen when permitted, so that authentication does not lose my destination.
47. As an office member, I want missing or forbidden destinations to explain the problem and offer Office runs, so that a bad link does not trap me.
48. As an office member, I want permissions rechecked after sign-in and when they change, so that an old screen cannot retain revoked privileges.
49. As an office member, I want unfinished request selections to survive navigation during the same signed-in visit, so that consulting another screen does not erase my work.
50. As a menu maintainer, I want unfinished menu edits preserved during that visit, so that moving between destinations does not lose my work.
51. As an office member or administrator, I want non-credential account and colleague forms preserved during that visit, so that I can resume unfinished edits.
52. As an account holder, I want passwords and temporary credentials excluded from navigation drafts, so that sensitive credentials are not retained by draft handling.
53. As an office member, I want a warning before refresh or tab closure discards unsaved work where the browser supports it, so that I can avoid accidental loss.
54. As an office member, I want saving or explicitly discarding a draft to clear it, so that old changes do not reappear.
55. As an account holder, I want sign-out to clear visit drafts, so that another signed-in person cannot inherit them.
56. As an office member, I want a retained draft to explain why it cannot be submitted after the deadline or cancellation, so that I understand the current limitation.
57. As an office member whose editing permission changed, I want an appropriate explanation without unauthorized actions, so that retained drafts do not bypass access rules.
58. As an office member, I want stale request drafts to remain associated with their original run, so that my selections are never silently submitted or moved to another run.
59. As an account holder whose session or office membership is revoked, I want protected screens and drafts to stop exposing office information, so that access removal remains effective.

## Implementation Decisions

- Introduce a shared authenticated application shell with destination navigation and separate screen composition. Split the existing home, run/request, menu, account/notification and colleague-management responsibilities along the agreed screen boundaries. Reuse the project's design-system components, tokens and accessible patterns; extend reusable components and their Storybook stories as needed.
- Persistent destinations are Office runs, Menus, Account, and administrator-only Run history and Colleagues. The announcement, request selection/editing, runner shopping-list and run-details screens are contextual destinations rather than persistent navigation entries. Their parent destination remains clear.
- Keep Office runs focused on the active run, the viewer's saved-request summary and permitted actions. Move history, request forms, announcement forms, full shopping lists, menus, account settings and colleague administration to their dedicated screens. Preserve the active-run empty state and announcement entry point.
- Use real screen URLs with refresh, bookmark, shared-link and browser Back/Forward support. Exact URL spelling and routing-library selection are implementation choices; no library or additional dependency was selected during the interview. Ensure serving and fallback behavior supports direct loading of the chosen URLs.
- Preserve existing run notification links, including the legacy run query parameter, when introducing screen URLs. Notification navigation must load authoritative current state and apply current access checks. Keep relevant notices available within the authenticated application as destinations change.
- After successful sign-in, continue to the originally requested internal screen if permitted. Preserve forced password setup and existing session rules. Missing or forbidden destinations show a useful message and an Office runs link; authentication and office-access failures retain their appropriate existing flows.
- After announcement or request submission/edit/withdrawal, show Office runs with updated state. Early closing opens the Runner's list when the resulting phase is Shopping. Existing empty-run cancellation rules take precedence; if closing instead ends a run, show its terminal summary.
- Collection or cancellation opens that run's terminal summary with only the information the viewer may see. Ordinary menu, account and colleague saves remain on their screen with confirmation. Existing operations that intentionally end a session or office membership, require credential setup or produce a private credential handoff retain those security flows.
- Every contextual run screen links to Office runs. Browser Back follows browsing history; successful state changes must not turn a revisited form into a duplicate submission or restore invalid actions.
- Keep deadline changes, early closing and cancellation on the active-run overview with existing permissions. Put unavailable-quantity recording and Everything collected on the Runner's list. The shopping-list workflow is available to the runner during Shopping; office administrator status alone grants no extra runner action.
- Reconcile contextual screens with live run state. When a run ends, show its terminal state and remove actions that no longer apply. When request acceptance closes, prevent further submission/edit/withdrawal according to existing rules. Draft preservation never overrides server deadlines, current revisions, permissions or validation.
- Run history is an administrator-only browser of collected and cancelled runs, initially ten summaries with Load more. Office administrators can open full retained request details and outcomes. Non-administrators must not be able to enumerate historical runs through history data contracts.
- A current office member may follow an ended-run link to run-summary metadata and their own request and collected/unavailable outcomes. A member without a saved request receives no other person's request in its place. Being the former runner does not grant historical access to other colleagues' requests.
- Enforce history authorization and historical response filtering on the server. Review history listing, run details, request reads and any other responses carrying terminal-run information, including lifecycle responses and shared payloads. Non-administrator terminal responses must exclude other colleagues' request lines, notes, prices, unavailable quantities and consolidated shopping/contribution data. Do not fetch full historical data and merely hide it in the frontend.
- Preserve existing active-run visibility and runner shopping access; the history restriction applies once a run becomes terminal. Recheck permissions on server operations, after sign-in and while signed-in state is refreshed. On role loss, stop privileged rendering and discard previously loaded privileged views; membership or session loss revokes protected access.
- Preserve unfinished non-credential forms across navigation within the same signed-in visit, scoped to the current account and edited entity/run. Include request drafts, menu edits and non-credential account/colleague edits. Exclude passwords and once-shown temporary credentials. No cross-refresh or cross-session draft persistence is required.
- Clear a draft after successful saving or explicit discard, and clear visit drafts on sign-out or loss of the authenticated session. If the run deadline, cancellation or editing-permission change blocks a retained draft, keep its permitted contents visible with an explanation and a link to current state. Do not keep protected information visible after office access is revoked.
- Never submit a draft automatically or move it to another run. Offer the supported browser warning before refresh/tab closure would discard unsaved work; browser-imposed limitations on warning display must be respected.
- Preserve existing request snapshots, coffee choices, quantity/note behavior, menu availability validation, revision conflicts, duration choices, single-active-run constraint and lifecycle. Collection and cancellation immediately release the active slot. There is no Returned state.
- Preserve menu-maintainer and office-administrator permissions as separate grants. Moving Account and Colleagues must preserve notification/device settings, name and password changes, departure, credential handoffs, membership operations and account deletion.
- This is an additive change to the existing React SPA and FastAPI application. No domain storage schema change or new service was agreed or required by the design. Select implementation details within the existing stack and public-configuration rules.

## Testing Decisions

- The final design confirmation includes the previously recorded verification requirements. Reuse existing test seams: the primary acceptance seam is full-stack Playwright against the running frontend, backend, worker and isolated PostgreSQL stack. No additional testing hook or application-only test endpoint is proposed.
- Good tests assert externally visible behavior: reachable destinations, correct URLs and browser history, visible state, persisted successful actions, retained/cleared drafts, permitted information and server rejection of unauthorized reads. Avoid assertions on router internals, component state, private helpers or module structure.
- Extend existing browser workflow coverage for authentication, runs, requests, menus, notifications, profile recovery, colleagues and account deletion. Existing tests already create synthetic users/menu data, use separate browser contexts and verify persisted state after refresh or another sign-in. Update assumptions that workflows are all on one page and that ordinary members can enumerate history.
- Cover regular office members, menu maintainers, office administrators, and a runner who is not an administrator. Verify desktop and phone layouts with accessible links/actions, clear current destination and no horizontal overflow. Reuse the existing Chromium, Firefox, WebKit and phone browser projects rather than introducing a new browser harness.
- Exercise screen URLs by direct load, refresh, bookmark-equivalent reopening, Back/Forward, sign-out/sign-in return, legacy notification links, missing runs and forbidden destinations. Include a completed run reached while another run is active, ensuring the link keeps its original run identity.
- Exercise announcement, request submission/edit/withdrawal, deadline changes, early close, unavailable quantities, collection and cancellation across screens. Assert the agreed success destinations and state after reload. Cover a run ending while a contextual screen is open and the existing no-items closing/cancellation edge case.
- Use multiple synthetic colleagues with distinguishable requests to verify own-outcome access. Assert that a non-administrator cannot browse history or retrieve other colleagues' past request details, even by issuing direct authenticated requests or using known run identifiers. Verify full details remain available to administrators.
- Extend the existing backend HTTP integration tests for run/history, requests, membership and account authorization. Reuse the application client, controlled clock and per-test PostgreSQL database fixture. Verify both denied history access and filtered own-outcome responses, including absence of other-request and consolidated shopping data. These are public-contract tests supplementing the browser seam, not a new internal test seam.
- Exercise administrator-role loss, editing-permission loss, session expiry and office-membership removal while screens or drafts are open. Check that privileged historical content stops displaying, blocked drafts cannot submit, and drafts never survive into another account's visit.
- Verify navigation away and back retains request, menu and non-credential account/colleague drafts; saving, discard and sign-out clear them. Verify deadline/cancellation messaging and original-run association. Test browser-supported unload-warning behavior without depending on custom native-dialog wording.
- Extend the existing React Testing Library/Vitest application and component tests for focused navigation, form-lifecycle and error-state behavior where this provides useful coverage beyond E2E. Existing application tests exercise session expiry, access loss and private credential handoffs; retain those guarantees after screen extraction.
- Maintain Storybook stories for every new or changed frontend component and relevant loading, empty, pending, failure, restricted-access and terminal states. Reuse existing Storybook Playwright interaction checks and desktop/phone visual baselines. Inspect intended visual differences before accepting baseline updates.
- During implementation, run relevant frontend formatting, lint, project type checks, unit, Storybook and visual checks, plus backend Ruff and affected backend integration tests. Maintain full-stack E2E tests; the build server handles long-running suites, so completing local work does not require the entire E2E suite.
- After implementation, exercise affected workflows in an isolated local application with Playwright MCP using dedicated synthetic accounts and disposable data. Follow the existing verification harness and test-environment guidance; preserve personal data. Report executed checks and browser workflows, results and any blocked verification with its reason.
- This publication changes only the specification. Validate its required sections, triage metadata, story numbering and local reference targets. Application tests and browser verification are not required for this documentation-only step.

## Out of Scope

- Implementing the feature or generating implementation tickets as part of this spec-publication request.
- A new visual direction, a design-system replacement or an exact copy of illustrative prototype implementation.
- Prototype notes, design comparison switches, scenario resets or sample identities/content in application navigation.
- A separate history browser for non-administrators, or access to other colleagues' past requests through former-runner status.
- Expanding administrator runner permissions or changing active-run request visibility.
- Changes to run lifecycle, request/menu business rules, payments, reimbursement or debt tracking.
- A persistent notification inbox, new notification channels or changes to notification audience policy.
- Draft restoration across refresh, browser closure, sign-out or a new authenticated visit; saved credential drafts; automatic draft submission or transfer between runs.
- A preselected routing library, dependency upgrade, new backend service or database redesign.

## Further Notes

- The user confirmed the complete shared understanding and requested publication through to-spec. This specification is ready for agent implementation; no interview decisions remain open.
- This specification supersedes the earlier requirement to place run history below the active run and permit all current office members to inspect everyone's historical requests. History browsing and full historical details are now administrator-only, with the explicit own-outcome exception above.
- The accepted prototype is evidence for screen separation and the approved Postcard Club design. Later confirmed lifecycle, menu, access and privacy rules take precedence over illustrative prototype behavior.
- Existing frontend/backend test facilities are already sufficient for the agreed verification plan. Routing implementation and exact screen addresses remain routine implementation choices rather than unresolved product decisions.
- Source context: [original build specification](../office-ordering/spec.md), [approved prototype](../office-ordering/prototype/frontend-prototype.html), [visual-direction decision](../office-ordering/issues/03-visual-direction.md), [lifecycle decision](../office-ordering/issues/02-run-lifecycle.md), [office-access decision](../office-ordering/issues/06-office-access.md), [shared domain glossary](../../GLOSSARY.md), and [testing reference](../../docs/reference/testing.md).

## Implementation completion

All seven implementation tickets are done on `integration/app-navigation`. See [verification](verification.md).
