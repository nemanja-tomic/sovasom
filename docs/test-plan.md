# Application test plan

Use these cases to verify office workflows and track full-stack Playwright coverage. Use the [testing reference](reference/testing.md#interactive-and-focused-verification) to start a disposable stack and the [release checklist](release-acceptance.md) for physical iPhone delivery and deployment checks.

Use synthetic accounts for an office administrator, a menu maintainer without administrator permission, and two other office members. Use a regular member as runner when checking role boundaries. Use separate browser contexts for different people or devices, and disposable runs and accounts for cancellation, departure, and deletion. Seed both shops, with different Blend and Specialty prices for a coffee item. Use the recording worker for notification cases.

Run cases marked **Smoke** after a build for a check from sign-in through collection and history. Each case can run on its own. **Full** means the linked specs assert the expected result. **Partial** means they cover some of it. **Pending** means it needs a full-stack case. These labels describe assertions in the suite. Record execution results separately.

## Sign-in and navigation

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| ACCESS-01 **Smoke** · Sign in and out | Sign in, reload Office runs, sign out, and reload again. | The session survives the first reload. The last reload shows Sign in. | [Full][auth] |
| ACCESS-02 · Rejected sign-in and writes | Open protected office data while signed out. Try a wrong password, then sign in and attempt sign-out without the required request token. | Signed-out access and the wrong password are rejected. The tokenless write is rejected and the valid session stays signed in. | [Full][auth] |
| ACCESS-03 · Session lifetime | In the disposable stack, restart services with a valid session. Separately reload with expired and revoked sessions. | The valid session survives restart. Expired and revoked sessions return to sign-in. | [Full][auth] |
| NAV-01 · Destinations and browser history | As a member and an administrator, open a permitted destination directly while signed out. Sign in, navigate away, then use Back, Forward, and reload. | Sign-in opens the requested destination. URLs and the current navigation label follow the screen. Run history and Colleagues are available only to administrators. | Full · [Profile][profile], [Menus][menus], [History links][history], [Colleagues][colleagues], [Runs][runs] |
| NAV-02 · Missing or restricted destination | As a regular member, open Colleagues and a link to a nonexistent run. | Each screen explains the problem and offers a way back to Office runs. | [Partial][colleagues] |
| NAV-03 · Phone-width and keyboard use | At a viewport 390 pixels wide, navigate by keyboard from Office runs to Menus and Account. Open an active request form and use its controls. | Navigation and controls fit without horizontal scrolling. Focus stays visible, follows reading order, and reaches the form actions. | Pending |
| NAV-04 · Drafts within a visit | Start non-credential edits on Account, Colleagues, Menus, and Announce a run. Navigate away and back. Save or discard a draft, then sign out with another draft open. Include a typed password. | Each draft stays with its form during the visit. Save, discard, and sign-out clear the applicable drafts. Password fields clear on navigation. | [Partial][profile], [colleagues][colleagues], [menus][menus], [runs][runs] |
| NAV-05 · Reload with unfinished work | Make an unsaved edit, try to reload after interacting with the page, and dismiss the browser warning. Save or discard, then reload. | A browser that supports the warning lets you stay with the draft intact. After save or discard, reload proceeds without the warning. | Pending |

## Shop menus

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| MENU-01 **Smoke** · Browse both shops | Open Menus as a member. Switch a coffee item between Blend and Specialty and find a bakery item. | Both shops are visible. Each coffee choice shows its own price. Bakery items show one price with no coffee choice. | [Partial][menus] |
| MENU-02 · Maintain the menus | As a maintainer without administrator permission, add coffee, another drink, and a bakery item. Edit a price, reorder items, mark one unavailable, and retire it. Observe as a member. | Changes persist after reload. Menus use the saved prices and order. Unavailable items appear disabled. Retired items disappear from the member’s menu. | [Partial][menus] |
| MENU-03 · Lose maintenance permission | Open a menu edit, then revoke the maintainer grant in another session. Check the editor and attempt a direct menu write as the member. | The editor explains the change and prevents saving. The server rejects the write. The member can still browse menus. | [Partial][menus] |

## Announce and close runs

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| RUN-01 **Smoke** · Announce and share | With no active run, announce a default 15-minute run and open Office runs as another colleague. | Both see the same run title, runner, and closing deadline. The new run accepts requests for both shops. | [Partial][runs] |
| RUN-02 · Duration choices | Open the announcement form. Check the presets and try 0, 1, 180, 181, and a fractional custom minute value. | Presets show 5, 10, 15, and 30 minutes. Custom durations allow whole minutes from 1 through 180 inclusive. Invalid values block announcement. | [Partial][runs] |
| RUN-03 · Competing announcements | Open the announcement form as two members before either submits. Submit from both browsers. | Only one run becomes active. The second submission explains the conflict and links to the active run. | [Full][runs] |
| RUN-04 · Change the deadline | As runner, extend and then shorten an open run. Check the new deadline as a member and try reopening after Shopping starts. | Both views show the new deadline while open. Once Shopping starts, the closing controls are unavailable. | Partial · [Runs][runs], [Notifications][notifications] |
| RUN-05 · Automatic closure | In separate trials, let a populated run and a run with zero submitted items reach their closing deadlines. | The populated run enters Shopping. The empty run is Cancelled and another run can be announced. | [Full][runs] |
| RUN-06 · Manual cancellation | As runner, cancel an open run with a reason. As a different administrator, cancel a Shopping run. | Both cancellations require confirmation, open the terminal summary, and free the slot. A supplied reason and submitted requests are retained. | [Full][runs] |

## Submit and manage requests

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| REQUEST-01 **Smoke** · Submit a request | During an open run, add coffee and bakery lines with quantities and a note. Submit and reload. Repeat as runner on a fresh run. | Office runs shows the saved request with its quantities, note, coffee choice, and estimated total. | [Full][requests] |
| REQUEST-02 · Validate request lines | Try to submit without any lines. Try zero, negative, or fractional quantities and add valid coffee and bakery lines. | Submission requires at least one valid line and positive whole quantities. Coffee starts on Specialty and supports Blend. Bakery has no coffee choice. | [Partial][requests] |
| REQUEST-03 · Edit after menu changes | Save a request, then rename, reprice, mark unavailable, or retire its menu items. Reopen the request. Edit a saved note, reduce an unavailable line, and add a current item. | Saved lines keep their original name, choice, and price. Unavailable or retired lines can be reduced or removed. Their quantities cannot increase. A new line uses its current menu details. | [Partial][requests] |
| REQUEST-04 · Withdraw and resubmit | Withdraw a saved request before closing, return to Office runs, then submit a fresh selection. | Withdrawal clears the summary. The fresh submission becomes the only saved request. | [Full][requests] |
| REQUEST-05 · Same account in two browsers | Keep a choose-items draft in one browser. Submit for the same run from another browser. Return to the draft and then discard it. | The first browser explains that a request was saved elsewhere. It shows the saved selection after discard, without overwriting it. | [Full][requests] |
| REQUEST-06 · Closing deadline and stale forms | Prepare a new request and a saved request in separate accounts before closing. Try submitting the new request and editing or withdrawing the saved one at or after the server deadline. End the run and revisit the draft after a new run starts. | Late writes are rejected even before the screen refreshes. The old draft explains the ended state and stays attached to the original run. | Partial · [Requests][requests], [Runs][runs] |

## Shop and collect

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| SHOP-01 **Smoke** · Close early and collect | With requested items from both shops, choose **Close requests now** as runner. Inspect the contributions, choose **Everything collected**, and announce another run. | Early close opens the shopping list with both shops. Collection opens the Collected summary and releases the active slot. | [Full][runs] |
| SHOP-02 · Group shopping quantities | Submit the same coffee choice and note from two accounts. Add lines with different notes or choices and a bakery item. Close the run and expand the groups. | Matching lines sum into one group with the right contributions. Different notes, choices, and shops stay distinct. | [Partial][runs] |
| SHOP-03 · Record unavailable quantities | Record a partial and a fully unavailable contribution. Try a quantity above the original, then collect and reopen the run as each requester. | The runner sees what remains to collect. Out-of-range entries leave saved quantities unchanged. Each requester sees their original quantity and personal outcome. | [Partial][runs] |
| SHOP-04 · Restrict runner actions | During Shopping, open Office runs as a member and as an administrator who did not announce the run. Try a direct collection or unavailable-quantity write as each. | The list and runner-only writes are denied to both. The administrator can still cancel from Office runs. | [Partial][runs] |

## History and personal outcomes

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| HISTORY-01 · Browse history | As administrator, open history with more than ten ended runs. Choose **Load more** and open an older run with a saved request. | The latest ten appear first. **Load more** adds older runs. Details show the retained request and outcome. | Full · [Runs][runs], [Account deletion][deletion] |
| HISTORY-02 · Restrict terminal details | With distinct requests on an ended run, check history and the run’s direct link as an administrator, a requester, the former runner without administrator permission, and a member without a request. Inspect the corresponding responses. | Only administrators can browse history and see full details. Other members see the run summary and any request of their own. Their responses omit other colleagues’ items, notes, prices, and shopping totals. | Partial · [Runs][runs], [History links][history] |
| HISTORY-03 **Smoke** · Reopen an older run | Start a new run, then reopen a previous run by its direct link and its legacy notification link. Reload and use the Office runs link and Back. | The links keep the original run selected and show its current terminal state. Editing and shopping actions stay unavailable. | Full · [History links][history], [Runs][runs] |

## Accounts and office membership

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| ACCOUNT-01 · Set up a colleague | As administrator, add a colleague and dismiss the temporary password after copying it. Sign in with it and try to access Office runs before and after setting a personal password. | The temporary password is shown once. Office access is blocked until personal password setup and sign-in succeed. | [Full][colleagues] |
| ACCOUNT-02 · Validate account setup | Try a duplicate login email, an email without a top-level domain such as `ana@office`, an expired temporary password, and a personal password shorter than 12 characters. Reset the expired credential and retry setup. | Each invalid attempt fails with guidance. The fresh temporary password allows setup on the existing account. | [Partial][colleagues] |
| ACCOUNT-03 · Update profile and password | Save a changed display name and reload. With two devices signed in, change the password and try the old and new passwords. | The name persists. Both sessions end. Only the new password signs in. | [Partial][profile] |
| ACCOUNT-04 · Recover credentials | As administrator, correct a colleague’s login email and reset their credentials while they are signed in on two devices. Use the replacement credentials and reopen their history. | Old sessions and credentials stop working. The new temporary password requires setup. Account identity and prior attribution stay the same. | [Partial][profile] |
| ACCOUNT-05 · Change grants independently | Grant administrator and menu-maintainer permissions separately. Remove administrator permission while the member views a privileged screen in another browser. | Changing one grant preserves the other. Previously displayed privileged content and actions disappear when access is refreshed. | [Full][colleagues] |
| ACCOUNT-06 · Protect the last administrator | Try demotion, removal, departure, and deletion of the final administrator. With two administrators, repeat using simultaneous demotions. | The office keeps at least one administrator, including when changes compete. | Pending |
| ACCOUNT-07 · Remove and restore access | Sign in on two devices. Remove and restore the member during Accepting requests, then repeat during Shopping. | Removal ends office access on both devices. The open request is withdrawn before closing and retained during Shopping. After restoration, prior grants stay unset and withdrawn requests stay withdrawn. | [Full][colleagues] |
| ACCOUNT-08 · Leave while running | Start a run as a member. Open **Leave office**, go back at the warning, then repeat and confirm. Check the retained run as administrator. | Going back preserves membership. Confirmation ends access and cancels the run. History keeps the former runner’s name. | [Partial][colleagues] |
| ACCOUNT-09 · Delete and reuse an email | After confirming a synthetic colleague’s deletion request, delete their account as administrator. Reopen saved runs and add a colleague using the same email. | Existing sessions end. Shared outcomes remain under Deleted colleague, with the deleted colleague’s request notes removed. The new account starts without the former account’s history or permissions. | [Partial][deletion] |

## Notifications

Use distinguishable actors and recipients with separate devices. Check the recording for the run under test and use the [notification rules](reference/notifications.md) to set up category, audience, deadline, and expiry variants.

| Case | Setup and action | Expected result | Playwright |
| --- | --- | --- | --- |
| PUSH-01 · Optional opt-in | Open Account in a supported browser with permission unset. Choose **Enable notifications** and deny the request. Try ordering, then repeat with push unavailable. | The permission prompt follows the explicit choice to enable notifications. Denial or lack of support shows guidance and leaves ordering usable. | Pending |
| PUSH-02 · Categories and device ownership | Register one device, attempt to claim it from another session, and register a second device for the same account. Toggle each category, reload both devices, and generate fresh events. | Devices stay session-owned. All three category settings persist across the account and apply independently to future delivery. | [Partial][notifications] |
| PUSH-03 · New-run audience | Announce a run with a runner, a recipient enabled on two devices, and a colleague with **New runs** turned off. | Both eligible devices receive a record. The runner and opted-out colleague are excluded. The payload links to the announced run and omits request details. | [Partial][notifications] |
| PUSH-04 · Joined-run updates | With at least two requesters and one non-requester, change the deadline, close early, and collect with a shortage. On a separate run, cancel as an administrator other than the runner. | Eligible requesters receive updates and the actor is excluded. An eligible runner receives the administrator cancellation. Only affected recipients get shortage wording, without item details. | [Partial][notifications] |
| PUSH-05 · Closing reminders | Compare eligible members with and without saved requests. Shorten the deadline into the reminder window, then extend and shorten it again. Repeat with an initially two-minute run and with withdrawal before dispatch. | Each eligible colleague without a request gets one reminder per run on each enabled device. The runner is excluded. Unsent reminders use the current deadline, and withdrawal restores eligibility before dispatch. Initial short windows suppress reminders unless edited. | [Partial][notifications] |
| PUSH-06 · Suppress obsolete events | Edit a request and an unavailable quantity, then let a separate empty run end. Generate an update and supersede it before dispatch. Repeat with an update that expires before dispatch. | No dispatch records appear for routine edits, automatic empty cancellation, superseded updates, or expired updates. | Pending |
| PUSH-07 · Lose delivery eligibility | With two devices, sign out on one and generate a fresh event. Repeat after session expiry, credential replacement, office departure, and account deletion. | Events reach only still-eligible devices. Account-wide access loss or credential replacement stops delivery to both. | [Partial][notifications] |
| PUSH-08 · Open a delayed notification | Save a notification link. After collection or cancellation, reopen it as a requester and then after loss of office access. | The link opens current authorized state for the same run. It never restores editing controls or reveals run data after access ends. | Partial · [Notifications][notifications], [History links][history] |
| PUSH-09 · Deduplicate foreground notices | With the app open as an eligible recipient, deliver the same recorded notification twice through the browser’s service worker. Open the notice. | The app shows one notice for the event. Opening it shows the current authorized run state. | Pending |

[auth]: ../frontend/tests/e2e/auth.spec.ts
[colleagues]: ../frontend/tests/e2e/colleagues.spec.ts
[deletion]: ../frontend/tests/e2e/account-deletion.spec.ts
[history]: ../frontend/tests/e2e/history-privacy.spec.ts
[menus]: ../frontend/tests/e2e/menus.spec.ts
[notifications]: ../frontend/tests/e2e/notifications.spec.ts
[profile]: ../frontend/tests/e2e/profile-recovery.spec.ts
[requests]: ../frontend/tests/e2e/requests.spec.ts
[runs]: ../frontend/tests/e2e/runs.spec.ts
