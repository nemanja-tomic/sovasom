# Backend access reference

Return to [development](../../development.md#checks-before-finishing). This page covers who may use
the office, the names a route uses to state what it needs, how to choose one for a new route, and the
decisions behind them.

## How it works

### What a route declares

`office/dependencies.py` has one name for each kind of access. A route declares the name as the type
of a parameter:

```python
@router.post("/account/profile")
def edit_profile(values: DisplayName, actor: LockedMember, db: Db):
    actor.account.display_name = values.display_name
```

| Name                   | Who gets through                         | Office lock | The route receives |
| ---------------------- | ---------------------------------------- | ----------- | ------------------ |
| `CurrentSession`       | Anyone signed in                         | No          | `LoginSession`     |
| `SignedInMember`       | A member, even with a temporary password | No          | `Member`           |
| `OfficeMember`         | Anyone with office access                | No          | `Member`           |
| `Administrator`        | An office administrator                  | No          | `Member`           |
| `LockedMember`         | Anyone with office access                | Yes         | `Member`           |
| `LockedAdministrator`  | An office administrator                  | Yes         | `Member`           |
| `LockedMenuMaintainer` | A menu maintainer                        | Yes         | `Member`           |

A `Member` holds the `account`, the `session` (the sign-in) and the `roles`. `member.id` is the
account's ID. Read permissions from `roles` instead of querying them:

```python
if Role.ADMINISTRATOR not in actor.roles:
    raise HistoryPermissionRequired
```

### The rules

`office/accounts/access.py` holds the rules. They are checked in this order, and the first one that
fails decides the error:

| Rule                                                   | Error                        | `CurrentSession` | `SignedInMember` | The other names |
| ------------------------------------------------------ | ---------------------------- | ---------------- | ---------------- | --------------- |
| The sign-in exists, is not revoked and has not expired | `sign_in_required`           | yes              | yes              | yes             |
| The account exists and is enabled                      | `sign_in_required`           | yes              | yes              | yes             |
| The security cookie belongs to the sign-in             | `csrf_rejected`              | yes              | yes              | yes             |
| The membership is active                               | `office_access_ended`        |                  | yes              | yes             |
| A temporary password has not expired                   | `temporary_password_expired` |                  | yes              | yes             |
| The password is a personal one                         | `personal_password_required` |                  |                  | yes             |

`Administrator`, `LockedAdministrator` and `LockedMenuMaintainer` then check the role. The first two
raise `administrator_required`, and the last one raises `menu_maintainer_required`.

The rule about the security cookie is the only one that needs the web request, so it is in
`office/dependencies.py`. It applies to every method that changes something. The middleware in
`create_app` makes a different check before it: the `Origin` header is right, and the token in the
`X-CSRF-Token` header is the one in the cookie. The middleware also protects signing in, when there is
no sign-in to compare with.

Code without a web request calls the functions in `office/accounts/access.py`. Each one takes the
database session, the digest of the sign-in's token and the current time:

| Function                | Same rules as                                 | Returns                                 |
| ----------------------- | --------------------------------------------- | --------------------------------------- |
| `require_session`       | `CurrentSession`, without the security cookie | The `LoginSession`, or raises the error |
| `require_member`        | `SignedInMember`, without the security cookie | The `Member`, or raises the error       |
| `require_office_access` | `OfficeMember`, without the security cookie   | The `Member`, or raises the error       |
| `has_office_access`     | `require_office_access`                       | `True` or `False`                       |

They read the sign-in, the account, the membership and the roles with one query. The query always
returns the current values from the database, also when the session loaded the same rows earlier.

The menu stream and push delivery use the same rules as the routes. The stream calls
`require_office_access` before it starts and `has_office_access` before each menu check, and ends when
access has ended. Push delivery calls `has_office_access` when it queues a message and again just
before it sends one. The only thing it adds to the rules is the person's notification preferences.

Signing in has no sign-in to check yet, so it can't use these functions. It checks the email address
and the password itself, and then calls `check_membership` and `check_temporary_password`, which the
functions above also use.

### The names that take the office lock

A name that starts with `Locked` works in three steps:

1. Check access without the lock. A visitor who isn't signed in is refused here, so they never wait
   for the lock or make others wait.
2. Take the office lock with `take_office_lock`. [ADR 0002](../../adr/0002-one-office-lock.md)
   explains what the lock protects.
3. Check access again with current values and a newly read clock. Someone can lose access, or a
   permission, while they wait. The route receives the `Member` from this second check.

The lock is held until the request's transaction ends. A route reads the time with
[`Clock`](tooling.md#use-annotated-for-fastapi-dependencies) in its body, so after it has the lock.

### Choose a check for a new route

1. A route that changes something uses a `Locked` name. Use `LockedAdministrator` or
   `LockedMenuMaintainer` when only they may do it, and `LockedMember` otherwise.
2. A route that only reads uses a name without `Locked`: `Administrator` when only they may see the
   data, and `OfficeMember` otherwise. A read that is already running when someone loses access may
   still answer, and the next one is refused. A route that shows a run
   [passes its `clock`](runs.md#reading-a-run), because closing an overdue run takes the lock.
3. When a permission needs its own message, use `LockedMember` or `OfficeMember` and check
   `actor.roles` in the route. Run history and office favourites do this.
4. Use `SignedInMember` or `CurrentSession` only for what someone needs before they have office
   access, such as choosing a personal password or signing out.
5. A streaming route checks access in its own dependency, because it must not use the request's
   database session. See [streaming endpoints](database.md#streaming-endpoints).

`backend/tests/test_route_access.py` goes through all routes and fails in two cases:

- A route doesn't check office access. The test lists the exceptions by method and path. Add a route
  there only for the reason in step 4 or when it is meant for visitors who are not signed in.
- A route with a method other than `GET`, `HEAD` or `OPTIONS` doesn't take the office lock. The only
  exceptions are signing in, signing out and choosing a personal password.

`backend/tests/test_access.py` calls the rules directly and covers every reason for refusal.

## Decisions

### One module for the rules, without FastAPI

**Reason:** The rules used to be written in several places, and the copies drifted. Someone who lost
access saw one of two messages, depending on which copy noticed it. The worker needs the rules as
well, so the module doesn't import FastAPI.

**Rejected:** One file for the rules and the names that routes use. The worker would then load web
code.

### A name in the route's signature

**Reason:** The signature shows who may use the route and whether it takes the office lock. The type
checker knows what the route receives, and a test can find a route without a check.

**Rejected:** Middleware. It runs for every address, including signing in, and doesn't know what a
route needs. A decorator. FastAPI reads a route's parameters from its signature, so it would not
supply the database session and the clock that only the decorator needs, and it would treat the
`Member` that the decorator passes to the route as part of the request.

### A `Member` with its roles

**Reason:** The roles come from the same query as the other values, so a route can check a permission
without another query and without a role typed as text.

**Rejected:** Passing the `Account` with a `has_role` helper, because each check would query the
database again.

### Check access again after the wait

**Reason:** A request can wait for the office lock while an administrator removes the person who sent
it. The second check refuses that request, so a removal takes effect at once. It raises the same
errors as the first check, so the person sees the same message whenever access ends.

**Rejected:** Only checking after taking the lock. Visitors who aren't signed in could then make
everyone else wait. A separate error for the second check, as before, which described the same
situation in different words.
