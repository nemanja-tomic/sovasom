from office.errors import Conflict, Invalid


class RequestsClosed(Conflict):
    message = "Requests are closed for this run."


class RequestAlreadySubmitted(Conflict):
    message = "You already submitted a request. Review the latest request."


class RequestChanged(Conflict):
    message = "Your submitted request changed. Review the latest request."


class ItemUnavailable(Conflict):
    message = "An item is unavailable. Review the current menus."


class UnavailableSelectionIncreased(Conflict):
    message = "An unavailable selection cannot be increased."


class CoffeeChoiceMismatch(Invalid):
    message = "Choose Blend or Specialty only for coffee items."


class SavedLineInvalid(Invalid):
    message = "Each saved line must belong to your request and appear once."
