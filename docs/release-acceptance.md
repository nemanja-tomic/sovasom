# Release acceptance

Use this checklist for candidate and real-device sign-off, separate from routine deployment. The
operator closed the implementation acceptance ticket on 2 December 2026 on the basis of documented
cases, deferring remaining execution. Unchecked cases remain unperformed, not passed.

The operator selected current iOS only and authorized live-deployment trials, including new-run
notifications to colleagues after informing them. Record the exact tested iOS version privately;
older iOS support is not claimed.

This reusable checklist records no device or live deployment passes. Completed observations and a
remaining-work summary are in ignored `.scratch/private/release-acceptance/device-results.md`. Keep
a completed copy and all screenshots, logs, device details, deployment values and CI links under
that private directory or private operator custody. Never paste subscription endpoints or
credentials into tracked files. Leave unperformed checks explicitly unperformed.

## Record and prerequisites

For each trial record the release commit and image digests, UTC time, tester, synthetic
actor/recipient aliases, device model, exact iOS version, installation, session, event/category,
expected result, observed result, elapsed time and private evidence reference. Use pass, fail,
blocked or unperformed; explain each exception. Record an explicit release decision and owner after
resolving failures.

- [ ] Confirm the authorized acceptance deployment with valid public HTTPS, real worker and external
      push transport. Use controlled synthetic accounts as actors and disposable runs. The operator
      explicitly accepted colleague receipt of production new-run notifications and will inform them
      before trials. Record that exception privately and confirm readiness before generating events.
      Preserve existing personal data.
- [ ] Record the exact current iOS version as the minimum claimed supported release, and the
      physical device model. The implementation capability floor is iOS 16.4; that is not a tested
      support claim. Older versions are outside this acceptance.
- [ ] Verify ordinary sign-in, request editing, shopping, collection and history without push.
      Confirm HTTPS/API/deep links work without certificate bypasses.
- [ ] Record actual useful TTLs and retry bounds from the release under test; use them to schedule
      the offline and stale-event trials below.

## Real iPhone matrix

Repeat every applicable row on the physical current-iOS device. Use a second synthetic account as
event actor and a separate recipient; actor exclusions can otherwise produce misleading delivery
failures. Reset only disposable runs and accounts. Record permission and subscription state before
and after each permission trial.

| Trial            | Procedure and expected observation                                                                                                                                                                                                                               |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Install/open     | Add to Home Screen, open the installed app, sign in and navigate. Ordinary tabs and Playwright WebKit are separate browser coverage, not installed-app delivery evidence.                                                                                        |
| Gesture opt-in   | Enable notifications from the installed app's explicit control. Confirm the permission prompt follows that gesture, enable the category, then generate an eligible event and observe receipt.                                                                    |
| Denial           | On a fresh disposable installation deny permission. Confirm useful guidance, no repeated automatic prompt and usable non-push workflows.                                                                                                                         |
| Revoke/re-enable | Revoke permission in device settings, generate an event, record non-receipt and displayed status; re-enable using the available device/app controls and generate a fresh event. Confirm receipt without replaying expired events.                                |
| Foreground       | Keep the installed app open; generate a new eligible event. Observe the visible notification and deduplicated supplementary notice, with current-state navigation.                                                                                               |
| Background       | Switch to another app, generate an event and record receipt and navigation.                                                                                                                                                                                      |
| Locked           | Lock the phone before generating an event; inspect visible content for privacy, then unlock and follow it. Record Focus and notification-preview settings.                                                                                                       |
| Normally closed  | Close the app normally without explicitly force-quitting it, generate an event and record receipt/opening. Describe the actual steps used.                                                                                                                       |
| Offline, useful  | Disconnect the recipient, generate an event, reconnect before useful expiry and record delivery/navigation and timing.                                                                                                                                           |
| Offline, expired | Disconnect, generate an event and reconnect after useful expiry. Record any late OS presentation separately; opening must show current authorized state with no obsolete actions. Do not equate server suppression with recall of an already dispatched message. |
| Force-quit       | Explicitly force-quit, generate an event, record observation and reopen. Keep results separate from normally closed behavior.                                                                                                                                    |
| Reboot           | Reboot and record unlock/open state, delivery observations and subsequent fresh-event delivery separately. No delivery/timing guarantee follows from a successful trial.                                                                                         |

## Events, privacy and navigation

- [ ] Test New runs, Updates to runs I joined and Closing reminders independently, with each
      category enabled and disabled. Check exclusions using the event rules in
      [Device notifications](push.md), including runner/actor exclusions and an administrator
      cancellation. Verify multi-device category behavior.
- [ ] Observe one useful closing reminder for an eligible colleague without a request, and none
      after submission/closure. Change a deadline and check that stale work is suppressed and an
      already sent reminder is not repeated.
- [ ] Test deadline change, early close, collection including unavailable quantities, and
      cancellation. Collection wording must not promise office arrival. Inspect lock-screen content
      for item, price and note disclosure.
- [ ] Keep a delivered notification, then change the run before opening it. Repeat for open,
      collected, cancelled and access-lost states. Navigation must authorize current state and never
      restore stale editing or shopping actions.
- [ ] Record stale/superseded events and no-push cases: routine request edits, unavailable-quantity
      edits and automatic empty-run cancellation.
- [ ] Record capability path. This release uses encrypted service-worker Web Push; if declarative
      push is introduced, add and verify both capability paths before accepting that release.

## Eligibility loss across devices

Use at least two controlled devices/sessions for one synthetic recipient. Repeat each row with fresh
disposable setup; create new eligible events _after_ the change. Previously dispatched notifications
cannot establish future eligibility.

| Change                   | Required result                                                                                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Logout                   | Logged-out session stops qualifying; an independently signed-in eligible device continues receiving.                                                                                                      |
| Session expiry           | Expired session stops qualifying; record actual expiry and worker dispatch times.                                                                                                                         |
| Credential reset         | Replaced credentials revoke applicable sessions/devices; fresh events do not reach those sessions. Sign in again and verify ordinary use.                                                                 |
| Office departure/removal | All former member's devices stop qualifying; office access is denied and active-run effects and named shared history remain correct.                                                                      |
| Account deletion         | All deleted account's devices stop qualifying, old sessions fail, request notes/identity are erased and shared outcomes show Deleted colleague. Reused email creates no link to former history or grants. |

Record worker-side dispatch evidence privately alongside observed receipt/non-receipt; absence on a
phone alone cannot distinguish eligibility suppression from OS delay. Check non-push usability and
current request/history outcomes after each change.

## Assembled automated and operational evidence

Use the exact candidate revision. A workflow definition or earlier passing run is not proof that
this candidate passed. Record run IDs, commit, results, skips and artifact references privately. Do
not update visual baselines merely to get green.

- [ ] CI backend units and real-PostgreSQL integration/concurrency/recovery tests, Ruff, frontend
      formatting/lint/typecheck, units, build, Storybook interactions and reviewed desktop/phone
      visual checks pass. Check production component/story coverage against the candidate source.
- [ ] Integrated Playwright passes desktop Chromium, Firefox, WebKit and phone layouts with the real
      backend/database/recording worker. The separate nightly or manually triggered E2E workflow
      must pass for this candidate before sign-off; it currently does not gate every deployment
      automatically.
- [ ] Retrieve actual isolated Terraform ownership/protection/retention evidence from
      [infrastructure verification](../infra/verification.md) and encrypted off-host
      restore/retention evidence from
      [backup acceptance](backup-recovery.md#retention-and-operational-acceptance). Verify the
      restored application is usable and recovery keys remain independent.
- [ ] Retrieve deployment, public TLS, migration/initializer rerun, compatible rollback/incompatible
      refusal, secret custody/rotation, registry cleanup and manual cold-boot unlock/login recovery
      evidence using
      [the deployment record](mac-mini-deployment.md#required-private-acceptance-record). Record the
      [current operational limitations](operations.md#current-operational-limitations) explicitly in
      the candidate's release decision; prior acceptance is not corrective code.
- [ ] Resolve failures and rerun affected checks. List every unavailable device, setup, CI or
      operational check. Keep release acceptance incomplete while agreed prerequisites lack verified
      evidence. Successful push trials remain best effort.

## Future execution sign-off

These checks describe full evidence collection when testing resumes. They are separate from
implementation closure under the documentation criterion.

- [ ] The agreed current-iOS baseline and all applicable matrix rows have actual results.
- [ ] Automated and operational evidence applies to this candidate; exceptions have an explicit
      operator disposition and no unverified prerequisite is hidden.
- [ ] The operator records the release decision privately. Only then complete the execution
      checklist, retaining private evidence custody.
