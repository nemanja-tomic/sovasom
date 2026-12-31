# Office access

Status: done
Blocked by: None

Effort map: [Backend architecture review follow-up](../backend-architecture/map.md), spec 4 (review candidate 3)

## Problem Statement

Before the app does anything for a colleague, it checks that they are signed in, that their account and office membership are active, and that they have replaced their temporary password. These rules are written in five places: the checks before a route, the second check after waiting for the office lock, signing in, push delivery and the menu stream. Part of them is repeated a sixth time, where the security token is issued. The copies have drifted. Someone who loses access sees one of two messages, depending on which copy noticed it.

Each feature also looks up permissions by itself, with the role typed as text. A misspelled role would silently match nobody. Nothing warns a developer who adds a route without any access check.

The office lock is a lock on one shared database row that makes changes wait their turn. It is not documented, and it is held in places that don't need it:

- Reading the active run, run details, run history and the colleague list takes it. Open run screens refresh every 5 seconds, so they wait for every change and for each other.
- Push delivery holds it while it waits for the push service, for up to 10 seconds per message. With a push service that takes 3 seconds, reading the active run took 3.02 seconds instead of 0.03 (measured 2026-12-30). Submitting a request takes the same lock, so it waits as well.

## Solution

One module holds the access rules. Routes, the menu stream and push delivery all use it. A route states what it needs with one short name, such as `LockedMember`, and receives a `Member` with the account, the sign-in and the roles. A test fails when a route has no access check.

Every change still takes the office lock. Reads no longer do, and nothing holds it while waiting for a push service.

Colleagues notice two things: the app no longer pauses while a push is sent, and someone who loses access always sees the same message.

## User Stories

1. As a colleague, I want my run screen to refresh without waiting for other people's changes, so that it stays up to date.
2. As a colleague, I want to submit or change a request while a push is being sent, so that a slow push service doesn't make me miss the closing deadline.
3. As a colleague, I want a run whose deadline has passed never to be shown as open, so that I don't start a request that can't be sent.
4. As a colleague, I want every change checked at the moment it is saved, so that an outdated screen can't change a closed run.
5. As a colleague who lost office access, I want the same clear message everywhere, so that I understand what happened.
6. As a colleague with a temporary password, I want to be sent to choose my own password, as today, so that I can enter the office.
7. As a colleague who signed out or left, I want notifications to stop, so that office news doesn't reach a device that has no access.
8. As an office administrator, I want a removed colleague's next action to be refused, also when it was already waiting, so that removal takes effect at once.
9. As an office administrator, I want two administrators never to be able to remove each other at the same moment, so that the office always has one.
10. As a menu maintainer, I want only people with the right permission to change menus, so that prices stay correct.
11. As a backend developer, I want one place for the access rules, so that a change applies to routes, the menu stream and push alike.
12. As a backend developer, I want to state what a route needs with one name, so that the signature shows who may use it and whether it takes the lock.
13. As a backend developer, I want a test to fail when I forget the access check, so that no route is public by accident.
14. As a backend developer, I want roles defined once, so that the type checker finds a misspelled one.
15. As a backend developer, I want the clock and settings as typed names, so that the type checker can check how routes use them.
16. As a backend developer, I want the reason for the single office lock written down, so that I don't weaken or replace it by mistake.

## Implementation Decisions

### The access rules

- `office/accounts/access.py` holds the rules and doesn't import FastAPI, because the worker uses them too. Names and parameters below are the intended shape:

  ```python
  @dataclass(frozen=True)
  class Member:
      account: Account
      session: LoginSession
      roles: frozenset[Role]

      @property
      def id(self) -> UUID: ...            # the account's ID

  require_session(db, token_hash, now) -> LoginSession
  require_member(db, token_hash, now) -> Member          # a temporary password is allowed
  require_office_access(db, token_hash, now) -> Member
  has_office_access(db, token_hash, now) -> bool
  take_office_lock(db)
  ```

- The rules are checked in today's order, and the first one that fails decides the error:

  | Rule                                                             | Error                        | `require_session` | `require_member` | `require_office_access` |
  | ---------------------------------------------------------------- | ---------------------------- | ----------------- | ---------------- | ----------------------- |
  | The sign-in exists, is not revoked and has not expired           | `sign_in_required`           | yes               | yes              | yes                     |
  | The account exists and is enabled                                | `sign_in_required`           | yes               | yes              | yes                     |
  | The membership is active                                         | `office_access_ended`        |                   | yes              | yes                     |
  | A temporary password has not expired                             | `temporary_password_expired` |                   | yes              | yes                     |
  | The password is a personal one                                   | `personal_password_required` |                   |                  | yes                     |

- `has_office_access` answers the same question as `require_office_access` without raising.
- `Member` and its roles are loaded with one joined query, not one query per table. The query always reads current values from the database, never rows that the session loaded earlier.
- Signing in has no session yet, so it can't use these functions. It keeps its own flow, but shares the membership and temporary-password rules with them instead of repeating them.
- Password hashing, revoking sign-ins and locking an account stay in `office/accounts/credentials.py`. The names of the cookies and `digest` move out of the routes file, so other features no longer import from it.
- Rejected: one file for the rules and the FastAPI names, because the worker would load web code. Passing the `Account` with a `has_role` helper, because each check would query the database again.

### What a route declares

- `office/dependencies.py` already has `Db`. It gets these names, each an `Annotated` type with its FastAPI dependency:

  | Name                   | Who gets through                          | Office lock | The route receives |
  | ---------------------- | ----------------------------------------- | ----------- | ------------------ |
  | `CurrentSession`       | Anyone signed in                          | No          | `LoginSession`     |
  | `SignedInMember`       | A member, even with a temporary password  | No          | `Member`           |
  | `OfficeMember`         | Anyone with office access                 | No          | `Member`           |
  | `Administrator`        | An office administrator                   | No          | `Member`           |
  | `LockedMember`         | Anyone with office access                 | Yes         | `Member`           |
  | `LockedAdministrator`  | An office administrator                   | Yes         | `Member`           |
  | `LockedMenuMaintainer` | A menu maintainer                         | Yes         | `Member`           |

- A locked name first checks access without the lock, so a visitor who isn't signed in never makes others wait. It then takes the lock and checks everything again with fresh values and a freshly read clock. Roles come from the second check.
- Run history and office favourites have their own refusal messages (`history_permission_required` and `favourites_permission_required`). Those routes check `actor.roles` themselves.
- The check that the security cookie belongs to the sign-in (`csrf_rejected`) stays part of `CurrentSession`, after the sign-in rules and before the membership rules, for every method that changes something. The check of the origin and the header stays in the middleware, because it also protects signing in. They are two different checks, not copies.
- `Clock` is a function that returns the current `datetime`, and `AppSettings` is the `Settings` object. Routes use them instead of `request.app.state`. `Clock` must be the function, not the time: FastAPI could otherwise read the time before the request gets the lock, and a deadline that passes during the wait would be missed.
- Tests keep replacing the clock through `create_app(settings, clock=...)`.
- Rejected: middleware for the access check. It runs for every address, including signing in, and doesn't know what a route needs. A decorator, because FastAPI doesn't see what it needs and it can't easily hand the `Member` to the route. Calling `datetime.now(UTC)` directly, because the tests move the clock.

### One message for lost access

- The check after waiting for the lock raises the same errors as the first one. `OfficeAccessUnavailable` and its code `office_access_unavailable` are removed.
- The frontend reacts to status 403 and never compares this code. Only stories and tests mention it, and they change to `office_access_ended` with "Your office access is no longer available." The screen title "Office access unavailable" is the frontend's own text and stays.

### Roles

- `Role` is a `StrEnum` with `administrator` and `menu_maintainer`, next to the `Grant` model, like `RunStatus`. All of `backend/office` uses it, including `office-setup` and administrator recovery.
- The column stays `String(32)`. The database rule, the migrations and the API responses keep the same text. No migration is needed.

### Run functions

- The functions in `office/runs/lifecycle.py` that take an `actor` or a `runner` receive a `Member`. `require_run` reads `actor.roles` instead of querying grants. Which person may do what stays in that module, and no rule or error changes.
- `member_left` and `member_erased` keep taking account IDs, because they can concern someone other than the signed-in person.

### The office lock

- [ADR 0002](../../docs/adr/0002-one-office-lock.md) records the decision: one lock for every change, reads without it, and never held while waiting for an outside service.
- `take_office_lock` is the only place that locks the `installation` row. It replaces the copies in the access check, `close_due_runs`, push delivery (for reminders and for sending) and administrator recovery. Recovery keeps its error for an office that is not set up. `office-setup` keeps its own lock, because the row doesn't exist yet.
- Reading the active run, run details, run history and the colleague list no longer takes the lock. The other reads already don't.
- `close_due_runs` first looks, without the lock, whether any run is due. It returns if none is. Otherwise it takes the lock, looks again and closes what is still due. The first look must not load `Run` objects, or the second one could reuse outdated values. Requests that already hold the lock can take it again without harm.
- A read loads the run before its shopping list. If a change lands in between, the runner has an old revision with a newer list, and an action with that revision is refused as today.
- Accepted: a read that is already running when someone loses access may still answer. The next one is refused.

### Sending a push

- Today one transaction checks a delivery, sends it and saves the result, and holds the lock throughout. It becomes three steps:
  1. Take the lock, check that the message should still go out, build the message, save, and release the lock.
  2. Send, with no transaction and no database connection.
  3. Take the lock again briefly and save the result. Skip this if the delivery is gone, is already completed, or was claimed by another worker in the meantime.
- Step 3 takes the lock because deleting an expired subscription touches the same rows as deleting an account, in a different order. Without the lock the two could block each other.
- Claiming a delivery before the check doesn't change. A crash while sending is still recovered after one minute, which is longer than the 10-second limit for sending.
- Accepted: someone who signs out between steps 1 and 2 can still get that one message.

### Documentation

- A new `docs/reference/backend/access.md` holds the table of names, the rules and their order, how to choose a check for a new route, and the decisions with their rejected alternatives. `docs/development.md` links to it.
- `backend/AGENTS.md` gains the rule: every route declares its access check with a name from `office/dependencies.py`.
- `database.md`, `errors.md`, `runs.md`, `worker.md` and `notifications.md` are corrected where they describe the lock, `current_session` or the menu stream's access check.
- `GLOSSARY.md` has the new term "Office access".

## Testing Decisions

- Good tests check what a caller can see: the response, the saved data, and whether a request waits. They don't check which function ran or how many queries it made.
- The existing tests through HTTP with real PostgreSQL are the proof that behaviour didn't change. Only these change: tests for the removed error code, tests that import moved functions, `test_lifecycle_module.py`, which must create a `Member`, and `test_history_read_rechecks_session_after_concurrent_deletion`.
- That last test demands that a read already running is refused. It is replaced by one that shows that the next read after a deletion is refused.
- One new test file calls the access rules directly, with real PostgreSQL and no HTTP. It covers every reason for refusal, and checks that `has_office_access` agrees with `require_office_access` in each case.
- One test goes through all routes of the app, including those of included routers, and fails when a route has no access check. Exceptions are listed by method and path:
  - No sign-in: `GET /api/health`, `GET /api/auth/csrf`, `POST /api/auth/login`.
  - Office access not needed: `GET /api/auth/session`, `POST /api/auth/logout`, `POST /api/auth/setup-password`.
  - The menu stream, `GET /api/office/menus/events`, has its own check, `stream_session`, which the test accepts.
- Tests for waiting hold the lock in one transaction, like `test_access_lost_while_waiting_for_the_office_lock`. They show that reads answer meanwhile, that a read with an overdue run waits and then closes it, and that a change goes through while a push is being sent.
- After the last ticket, exercise this once in the running app with Playwright MCP: announce, request, collect, open the history and the colleague list, then remove a colleague while their screen is open and check the message they get.
- Every ticket passes `ruff check`, `ruff format --check`, ty and the backend suite. Ticket 02 also passes the frontend checks. The Sonar `scan` runs once on the finished branch, and no ticket becomes `Status: done` before it passes.

## Out of Scope

- Removing `/api/office/home`. App windows that are open during the release would show "Connection lost. Reconnecting…" until they are reloaded. Spec 5 on the map.
- Response models, and the query per colleague that `account_profile` makes: spec 5.
- The rest of push delivery, including one query for all eligible devices and rules per category: spec 6.
- Limiting failed sign-ins, and moving password hashing out of the lock.
- Smaller locks, for the reasons in ADR 0002.
- New screens or other frontend behaviour.

## Further Notes

- Commits: the developer allowed commits and merges for this spec on 2026-12-30, but only on the integration branch `office-access`, created from `main` when `implement-spec` starts, and on the implementers' worktree branches. Merging into `main` needs the developer's specific approval after the changes are verified. The same goes for pushing and deleting the integration branch.
- Commit messages have no `Co-Authored-By` or other attribution line.
- The first commit on `office-access` holds this spec, its tickets, ADR 0002, the glossary entry and the map update, so that every worktree has them. Run the public configuration check before each commit, as `AGENTS.md` says.
- Tickets 03 and 06 can run at the same time as 04 and 05. Expect small merge conflicts in the documentation.
- Each ticket is self-contained for an agent that has not seen the grilling conversation. The code was read on 2026-12-30 at `c81d5d5`.
