# Transactions and domain errors

Status: ready-for-agent
Blocked by: None

Effort map: [Backend architecture review follow-up](../backend-architecture/map.md)

## Problem Statement

Every backend route decides for itself when to save its changes. There are 41 `db.commit()` calls in the request path, and ten of them exist only to save closed runs just before raising an error. FastAPI also runs a dependency's cleanup after sending the response by default, so moving the commit into the session dependency without care would report success for a save that then fails.

Business rules raise `HTTPException`, so they depend on HTTP even when no web request is involved. Errors carry only an English sentence, and the frontend compares one of those sentences to decide whether requests are closed. Three handlers treat any broken database rule as one specific problem, so a bug can be reported as "That email is already in use." with nothing logged. Messages written for people, such as "Enter a valid email.", are replaced by "Check the supplied values."

Separately, each open menu stream holds a database connection until the person closes the screen. The app allows 15 connections, so about 15 open request screens would block everyone else.

## Solution

One shared session dependency saves a request's changes when the route succeeds, before the response is sent, and undoes them on any error. Domain code raises typed errors that know nothing about HTTP. One handler turns them into a response with a sentence for people and a stable code for the frontend. Broken database rules are translated by name, next to the save that can break them. Validation messages written for people reach them. The menu stream checks access in a short session that closes before streaming starts.

## User Stories

1. As a colleague, I want to be told when my change was not saved, so that I don't rely on something that was lost.
2. As a colleague, I want a rejected form to say what is wrong, so that I can correct it.
3. As a colleague, I want the app to keep working while many of us have the request screen open, so that a run isn't blocked by its own popularity.
4. As a colleague, I want the request form to lock when requests close, whatever the wording of the message, so that I don't edit a request that can no longer be sent.
5. As a runner, I want the closing deadline respected exactly, so that an expired run can't be extended and a retained request can't be withdrawn.
6. As a runner, I want a rejected run action to show the server's reason, so that I'm not told to check a connection that works.
7. As an office administrator, I want "That email is already in use." only when that is the problem, so that I don't chase the wrong cause.
8. As a frontend developer, I want every application error to carry a stable code, so that I never compare English sentences.
9. As a backend developer, I want one place that saves or undoes a request's changes, so that no route can forget to save or save half of its work.
10. As a backend developer, I want to add an error by writing a class with a category and a message, so that the status and the code follow without extra steps.
11. As a backend developer, I want domain code free of FastAPI, so that the worker, commands and tests can call it directly.
12. As an operator, I want an unexpected broken database rule logged as an error, so that bugs are visible.
13. As an operator, I want rejected values kept out of error responses, so that passwords are never sent back.

## Implementation Decisions

### Saving a request's changes

- The session dependency opens `sessions.begin()`: it commits when the route returns and rolls back on any exception.
- It is declared with `scope="function"`, so the commit happens **before** the response is sent. Tested against FastAPI 0.165.0: with the default scope a failing commit still gives the client a 200; with function scope the failure reaches the exception handlers.
- Routes and dependencies use one shared alias, `Db = Annotated[Session, Depends(database, scope="function")]`, so the scope can't be forgotten. `database` and `Db` move out of the accounts routes into `office/dependencies.py`.
- No route or domain function calls `commit()` or `rollback()`. A route that needs database-generated values in its response calls `flush()` or `refresh()`. Leftover commits are not compatible with `sessions.begin()`, so all routes move in one ticket.
- **Closing due runs stays in the request's own transaction**, under the office lock. If the request fails, the closing is undone with it. Nothing is lost: it is worked out again from `closes_at` by the worker, about a second later, or by the next read. The `commit=` parameter of `close_due_runs` is removed.
  - Rejected: a separate transaction first, as the architecture review proposed. It releases the office lock between closing due runs and acting on the run. A run can pass its closing deadline in that gap and still look open, so its deadline could be extended or a request withdrawn.
- The worker's "close due runs" step opens `sessions.begin()`, because `close_due_runs` no longer commits. Push delivery keeps its explicit commits, because it must save its claim before calling the push service.

### Menu stream

- `/api/office/menus/events` checks access through a plain dependency that opens its own session, runs the existing access checks and closes the session before streaming starts. The access rules don't change, and a signed-out visitor still gets a 401.
- The old route held a connection per stream because `database` had FastAPI's default request scope, which ends only when the stream does. Measured on the app: 14 streams held 14 connections before the change and 0 with it.
- Rejected: the ordinary access checks with the function-scoped `Db`. They release the connection around the first event, but they hold it across several steps that each need a worker thread. When 60 screens opened at once, all 15 connections were held by requests waiting for a thread and all 40 threads were waiting for a connection, so none got a menu within 8 seconds. The plain dependency does all its work in one thread: all 60 got their menu in about half a second. Measured on FastAPI 0.165.0.

### Error types

- `office/errors.py` holds `DomainError` and six categories. It does not import FastAPI. Each feature keeps its own errors in its `errors.py`.
- Each distinct rule has one class with a category as parent and a `message`:

  ```python
  class RunChanged(Conflict):
      message = "This run changed. Review the latest state and try again."
  ```

- **The code comes from the class name**: `RunChanged` becomes `run_changed`, converted once in the base class. One test holds the full list of codes, so a rename fails it and prompts a check of the frontend.
- **The HTTP status comes from the category**, in one table in the web layer:

  | Category | Status |
  | --- | --- |
  | `Unauthenticated` | 401 |
  | `Forbidden` | 403 |
  | `NotFound` | 404 |
  | `Conflict` | 409 |
  | `Invalid` | 422 |
  | `Unavailable` | 503 |

- No `HTTPException` remains in `office/`. Access checks change only what they raise; restructuring them is spec 4 on the map.

### Error response

- Every application error has this body, with the status as the normal HTTP response status only:

  ```json
  {"detail": "This run changed. Review the latest state and try again.", "code": "run_changed"}
  ```

- This includes CSRF rejections (`csrf_rejected`) and unhandled exceptions (`server_error`), which are produced in middleware.
- The `X-Error-Code` header is removed.
- Responses FastAPI's router produces itself, for an unknown path or a wrong method, keep FastAPI's body without a code.
- Rejected: RFC 9457 problem details, which mainly help public APIs with many unrelated clients. Rejected: renaming `detail` to `message`, which breaks FastAPI's convention for no gain.

### Error list

Statuses and sentences stay as they are today, except where noted.

| Class | Category | Message |
| --- | --- | --- |
| `SignInRequired` | Unauthenticated | Please sign in again. |
| `WrongCredentials` | Unauthenticated | Email or password is incorrect. |
| `CurrentPasswordIncorrect` | Unauthenticated | Current password is incorrect. |
| `CsrfRejected` | Forbidden | Refresh the page and try again. |
| `TemporaryPasswordExpired` | Forbidden | Temporary password expired. Ask an office administrator for help. |
| `PersonalPasswordRequired` | Forbidden | Choose a personal password before entering the office. |
| `OfficeAccessEnded` | Forbidden | Your office access is no longer available. |
| `OfficeAccessUnavailable` | Forbidden | Office access unavailable. |
| `PasswordUnchanged` | Invalid | Choose a different new password. |
| `TemporaryPasswordReused` | Invalid | Choose a personal password different from the temporary password. |
| `AdministratorRequired` | Forbidden | Only office administrators can manage colleagues. |
| `ColleagueNotFound` | NotFound | Colleague not found. |
| `ActiveMembershipNotFound` | NotFound | Active office membership not found. |
| `EmailTaken` | Conflict | That email is already in use. |
| `LastAdministrator` | Conflict | Keep at least one office administrator. |
| `DeletionNotConfirmed` | Invalid | Confirm the account holder requested deletion. |
| `MenuMaintainerRequired` | Forbidden | Only menu maintainers can change menus. |
| `FavouritesPermissionRequired` | Forbidden | Only administrators and menu maintainers can change favourites. |
| `MenuItemNotFound` | NotFound | Menu item not found. |
| `MenuChanged` | Conflict | Menu changed. Refresh before reordering. |
| `FavouritesInvalid` | Invalid | Choose distinct, current menu items. |
| `CoffeeOutsideCoffeeShop` | Invalid | Coffee choices belong to the coffee shop. |
| `RunNotFound` | NotFound | This run could not be found. |
| `RunnerRequired` | Forbidden | Only the runner can take this action. |
| `RunnerOrAdministratorRequired` | Forbidden | Only the runner or an office administrator can take this action. |
| `HistoryPermissionRequired` | Forbidden | Only office administrators can browse run history. |
| `RunAlreadyActive` | Conflict | A colleague already announced the active run. The latest run is shown below. |
| `RunEnded` | Conflict | This run has already ended. Refresh to see the latest state. |
| `RunChanged` | Conflict | This run changed. Review the latest state and try again. |
| `RequestsStillOpen` | Conflict | Close requests before marking the run collected. |
| `RequestLineNotFound` | NotFound | This request line could not be found. |
| `UnavailableQuantityTooHigh` | Invalid | Unavailable quantity cannot exceed the requested quantity. |
| `HistoryCursorIncomplete` | Invalid | Both history cursor fields are required. |
| `RequestsClosed` | Conflict | Requests are closed for this run. |
| `RequestAlreadySubmitted` | Conflict | You already submitted a request. Review the latest request. |
| `RequestChanged` | Conflict | Your submitted request changed. Review the latest request. |
| `ItemUnavailable` | Conflict | An item is unavailable. Review the current menus. |
| `UnavailableSelectionIncreased` | Conflict | An unavailable selection cannot be increased. |
| `CoffeeChoiceMismatch` | Invalid | Choose Blend or Specialty only for coffee items. |
| `SavedLineInvalid` | Invalid | Each saved line must belong to your request and appear once. |
| `NotificationsNotConfigured` | Unavailable | Notifications are not configured yet. |
| `SubscriptionInUse` | Conflict | This subscription belongs to another sign-in. Disable it first. |

- `RunAlreadyActive` covers both the check before saving and the database rule. The second sentence used today, "…Refresh to see it.", is dropped.
- `RequestsClosed` is raised both for request changes and for run actions that need an accepting run, which already share the sentence.
- `profile` blank-name rejection becomes a validation rule (see below), so it has no class.

### Broken database rules

- A small `constraint_errors({...})` context manager wraps the flush that can break a rule. It maps the constraint's name to a domain error class. A constraint that is not listed re-raises the original `IntegrityError`, which is logged and answered as a 500.
- Two rules need it: `accounts_email_key` gives `EmailTaken` when creating a colleague and when resetting credentials with a new email, and `uq_runs_single_active` gives `RunAlreadyActive` when announcing a run. The office lock and earlier checks cover the others.
- Rejected: one central list in the HTTP error handler, which would translate only for web requests.

### Validation messages

- A rejected value gives status 422 and code `invalid_input`:

  ```json
  {
    "detail": "Enter a valid email.",
    "code": "invalid_input",
    "fields": [{"field": "email", "message": "Enter a valid email."}]
  }
  ```

- `detail` joins the messages our own validators wrote, without Pydantic's "Value error, " prefix. When there are none, it stays "Check the supplied values.", because the library's sentences ("String should have at least 12 characters") are written for developers.
- `fields` lists every rejected field, including the library's messages. It is for debugging; the screens don't use it yet. `field` is the dotted location without the leading `body` or `query`.
- The rejected value is never in the response.
- The hand-written blank check when editing a display name becomes a validator with the same message, "Enter a display name."

### Frontend

- `ApiError.code` is read from the response body instead of the header.
- `RequestPanel` locks when the code is `requests_closed`, not when the sentence matches.
- `RunsPanel` shows the server's message whenever the error has a code, and keeps the connection message for errors without one. It has no notice for `run_already_active`: only announcing a run returns that code, and that happens on `AnnouncementScreen`, which shows the server's message.
- Every other screen keeps showing `detail`. A new code needs a frontend change only when a screen must react to it. Form errors stay in one alert per form.

### Tooling

- Ruff selects `TRY` and ignores `TRY003` everywhere. `TRY003` objects to messages at the raise site, which Pydantic validators and scripts need, and accounts for 101 of 116 findings at grilling time. The other 15 are fixed.

### Documentation

- New `docs/reference/backend/errors.md`: response body, categories, how to add an error, broken database rules, validation messages, and decisions with rejected alternatives. `docs/development.md` and `backend/AGENTS.md` point to it.
- `docs/reference/backend/database.md` gains a section on when a request's changes are saved, with its decisions.
- `logging.md` and `tooling.md` are corrected where they describe the old 500 body and the postponed `TRY` rules.
- No ADR, because these choices can be changed later without much cost. No glossary change, because no business terms change.

## Testing Decisions

- Test through the HTTP interface against real PostgreSQL with the existing `office` fixture. Assert the status, `code` and stored state, not which function ran.
- `DomainError` codes, `constraint_errors` and the message rules for validation also get direct tests, without HTTP.
- A commit that fails must not produce a success response. A failed request must leave none of its changes behind.
- A request that fails after a run fell due returns the correct error, and the next read shows the run closed.
- The existing race tests (deadline, announcement, departure, last administrator) must keep passing with the same outcomes.
- Frontend unit tests cover the reactions to codes. Component stories and mocks that build `ApiError` include the code.
- Tickets that change what people see (02 and 06) update the affected Playwright scenarios and are checked in the running app with Playwright MCP.
- Every ticket passes `ruff check`, `ruff format --check`, ty and the affected suites, and the Sonar `scan` before `Status: done`.

## Out of Scope

- Moving run transitions into one module: spec 3 on the map.
- Restructuring access checks, roles and the office lock: spec 4.
- Response models, OpenAPI export and a generated frontend client: spec 5.
- Restructuring push delivery and its commits: spec 6.
- Showing validation messages beside each form field.

## Further Notes

- Each ticket is self-contained for an agent that has not seen the grilling conversation. Counts were taken on 2026-12-28 at `892ee8d`; recount before relying on them.
