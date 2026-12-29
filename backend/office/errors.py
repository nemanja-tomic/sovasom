"""Errors raised by domain code. They know nothing about HTTP."""

import re
from typing import ClassVar


class DomainError(Exception):
    """A broken business rule. Subclass a category below and set `message`."""

    message: ClassVar[str]
    code: ClassVar[str]

    def __init_subclass__(cls, **kwargs):
        super().__init_subclass__(**kwargs)
        cls.code = re.sub(r"(?<!^)(?=[A-Z])", "_", cls.__name__).lower()

    def __init__(self):
        super().__init__(self.message)


class Unauthenticated(DomainError):
    """The visitor has not proved who they are."""


class Forbidden(DomainError):
    """The colleague may not do this."""


class NotFound(DomainError):
    """The thing asked for does not exist."""


class Conflict(DomainError):
    """The request does not fit the current state."""


class Invalid(DomainError):
    """The supplied values break a rule."""


class Unavailable(DomainError):
    """The office has not set up what this needs."""
