# Backend errors reference

Return to [development](../../development.md#checks-before-finishing). This page covers how the
backend rejects a request, the response body, and how to add an error.

## How it works

### Response body

A rejected request has the error's HTTP status and this body:

```json
{
  "detail": "This run changed. Review the latest state and try again.",
  "code": "run_changed"
}
```

- `detail` is a sentence for people. Its wording can change at any time.
- `code` is stable. The frontend reads it as `ApiError.code` and compares codes, never sentences.

Most screens only show `detail`. A new code needs a frontend change only when a screen must react
to it, as the request form does when it locks on `requests_closed`.

Every error the application produces has this body. Rejected input adds `fields`: see
[Validation messages](#validation-messages). FastAPI answers a few requests itself, without a
`code`: see [FastAPI responses without a code](#fastapi-responses-without-a-code).

### Domain errors and categories

Domain code raises a subclass of `DomainError`, defined in `office/errors.py`. That module and the
features' `errors.py` modules don't import FastAPI, so the worker, commands and tests can call
domain code without a web request.

Each error belongs to one category, and the category decides the status:

| Category          | Status | Use it when                                      |
| ----------------- | ------ | ------------------------------------------------ |
| `Unauthenticated` | 401    | The visitor has not proved who they are          |
| `Forbidden`       | 403    | The colleague may not do this                    |
| `NotFound`        | 404    | The thing asked for does not exist               |
| `Conflict`        | 409    | The request does not fit the current state       |
| `Invalid`         | 422    | The supplied values break a rule                 |
| `Unavailable`     | 503    | The office has not set up what the request needs |

`office/error_responses.py` holds the table of statuses and builds the body. `create_app` registers
one exception handler, for `DomainError`, that uses it.

### Errors produced outside domain code

Three errors don't come from the `DomainError` handler. They use the same body builder:

| Code            | Status | Produced by                                        | When                                   |
| --------------- | ------ | -------------------------------------------------- | -------------------------------------- |
| `csrf_rejected` | 403    | The CSRF middleware in `create_app`                | The origin or CSRF token is wrong      |
| `invalid_input` | 422    | The handler for FastAPI's `RequestValidationError` | A supplied value fails validation      |
| `server_error`  | 500    | `RequestLogMiddleware`, in `office/request_log.py` | An exception that nothing else handles |

The CSRF middleware answers before routing, so an exception raised there would not reach the
handler. It builds the response from the `CsrfRejected` class instead. The
[access check](access.md#the-rules) of a route raises the same class when the token does not match the
signed-in session.

`invalid_input` and `server_error` have no domain error class. Their codes are in `WebErrorCode` in
`office/error_responses.py`. The [logging reference](logging.md#unhandled-exceptions) covers how an
unhandled exception is logged.

### Validation messages

FastAPI checks the supplied values against the route's Pydantic models. When it rejects them,
`invalid_input_response` in `office/error_responses.py` answers with status 422 and this body:

```json
{
  "detail": "Enter a valid email.",
  "code": "invalid_input",
  "fields": [{ "field": "email", "message": "Enter a valid email." }]
}
```

People see `detail`. It joins the messages that our own validators wrote and shows a repeated
message once. When only Pydantic's own checks failed, it is "Check the supplied values.", because
Pydantic writes for developers: "String should have at least 12 characters".

`fields` is for debugging, and no screen uses it yet. It lists every rejected field, including
those with Pydantic's messages. `field` is the dotted location without the leading `body` or
`query`. Some locations need explaining:

| `field`                           | Meaning                                                        |
| --------------------------------- | -------------------------------------------------------------- |
| `lines.0.SavedLineInput.quantity` | A request edit accepts two kinds of line and reports on both   |
| Empty                             | The rule covers the whole body, such as a coffee item's prices |
| `21`                              | The JSON is malformed at this character                        |
| `path.run_id`                     | The value is in the URL's path                                 |

To write a message for people, raise `ValueError` with a full sentence in a validator:

```python
def required_display_name(value: str) -> str:
    if not (name := value.strip()):
        raise ValueError("Enter a display name.")
    return name
```

- Pydantic checks limits such as `min_length` first, so a value that breaks one never reaches the
  validator. Leave out a limit that the validator covers.
- The response never contains a rejected value, which could be a password. Don't put the value in
  the message. Catch a `ValueError` from a library, such as `urlsplit`, and raise your own, because
  the library's message can quote the value.

### Broken database rules

Usually a check before saving finds the problem, and the code raises a domain error. Use
`constraint_errors`, from `office/database.py`, when only the database can decide, such as whether
an email is already in use. It maps a constraint's name to the domain error to raise:

```python
account.email = values.email
with constraint_errors({"accounts_email_key": EmailTaken}):
    db.flush()
```

- Flush inside the block. SQLAlchemy sends pending changes at the next flush, query or commit, so
  without the flush the rule breaks after the block.
- Don't run a query between the change and the block. A query flushes pending changes, so the rule
  would break before the block.
- List only the constraints that a person can break and correct. Any other broken rule raises the
  original `IntegrityError`. The response is a 500 with the code `server_error`, and one
  [`unhandled exception`](logging.md#exceptions) line names the constraint without the rejected
  values.
- Write the mapping in the call. `test_mapped_constraints_exist_in_the_models` reads the names from
  the code and fails when a constraint is renamed in the models and not in the mapping.

Two rules need it:

| Constraint              | Error              | Where                                                |
| ----------------------- | ------------------ | ---------------------------------------------------- |
| `accounts_email_key`    | `EmailTaken`       | Creating a colleague, and resetting with a new email |
| `uq_runs_single_active` | `RunAlreadyActive` | Announcing a run                                     |

### FastAPI responses without a code

FastAPI answers these requests itself. The responses keep its body, such as
`{"detail": "Not Found"}`, and have no `code`:

| Request                                                         | Status |
| --------------------------------------------------------------- | ------ |
| An unknown path                                                 | 404    |
| A method the path doesn't accept                                | 405    |
| A JSON body with invalid UTF-8 or a number of over 4,300 digits | 400    |

Other malformed JSON gets [`invalid_input`](#validation-messages).

### Add an error

1. Add a class to the feature's `errors.py`, with a category as its parent and a `message`:

   ```python
   class RunChanged(Conflict):
       message = "This run changed. Review the latest state and try again."
   ```

2. Raise it from domain or route code: `raise RunChanged`. Ruff rejects `HTTPException`
   (`TID251`).
3. Add its code to `CODES` in `backend/tests/test_errors.py`.

The code comes from the class name: `RunChanged` becomes `run_changed`. `DomainError` converts it
once, when the class is defined. Reuse a class when the rule is the same. For example, changing a
request and changing a closing time both raise `RequestsClosed`.

`test_every_error_code_is_listed` fails when a class is added, removed or renamed. After a rename,
search `frontend/src` for the old code before updating the list.

## Decisions

### Typed errors in domain code

**Reason:** A business rule holds whether a web request, the worker or a test runs it. A class per
rule gives it a name that code can catch and a test can assert, and keeps its sentence in one place.

**Rejected:** Raising `HTTPException` from domain code, which ties every caller to HTTP and repeats
statuses and sentences at each raise site.

### The class name gives the code

**Reason:** Adding an error takes one class, and a code can't disagree with its class. The list of
codes in the test makes a rename visible.

**Rejected:** Writing each code by hand beside its message, which adds a step and lets the two drift
apart.

### The category gives the status

**Reason:** One table in the web layer maps six categories to statuses, so domain code never
mentions a status and similar errors always get the same one.

**Rejected:** A status on each error class, which puts HTTP back into domain code.

### Broken database rules are translated beside the save

**Reason:** The code that saves knows what the person tried to do, so it knows which rules they can
break and what to tell them. The worker, commands and tests get the same domain error as a web
request. Naming the constraint keeps a bug from being reported as a person's mistake.

**Rejected:** One central list in the HTTP error handler, which would translate only for web
requests. Catching every `IntegrityError` around the save, used before, which reported any broken
rule as "That email is already in use." and logged nothing.

### Only our own validation messages reach people

**Reason:** A sentence written for the form tells the person what to correct. Pydantic's sentences
use words such as "string" and "integer", so they stay in `fields` for developers.

**Rejected:** One general sentence for every rejection, used before, which hid the messages already
written. Showing Pydantic's messages, which describe types instead of the form. Returning FastAPI's
default body, which contains the rejected value.

### The code is in the body

**Reason:** The sentence and the code arrive together, and every error has the same shape.

**Rejected:** The `X-Error-Code` header used before, which only one error set. RFC 9457 problem
details, which mainly help public APIs with many unrelated clients. Renaming `detail` to `message`,
which breaks FastAPI's convention for no gain.
