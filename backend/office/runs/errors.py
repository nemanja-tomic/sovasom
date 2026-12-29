from office.errors import Conflict, Forbidden, Invalid, NotFound


class RunNotFound(NotFound):
    message = "This run could not be found."


class RunnerRequired(Forbidden):
    message = "Only the runner can take this action."


class RunnerOrAdministratorRequired(Forbidden):
    message = "Only the runner or an office administrator can take this action."


class HistoryPermissionRequired(Forbidden):
    message = "Only office administrators can browse run history."


class RunAlreadyActive(Conflict):
    message = "A colleague already announced the active run. The latest run is shown below."


class RunEnded(Conflict):
    message = "This run has already ended. Refresh to see the latest state."


class RunChanged(Conflict):
    message = "This run changed. Review the latest state and try again."


class RequestsStillOpen(Conflict):
    message = "Close requests before marking the run collected."


class RequestLineNotFound(NotFound):
    message = "This request line could not be found."


class UnavailableQuantityTooHigh(Invalid):
    message = "Unavailable quantity cannot exceed the requested quantity."


class HistoryCursorIncomplete(Invalid):
    message = "Both history cursor fields are required."
