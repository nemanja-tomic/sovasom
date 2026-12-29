from office.errors import Conflict, Forbidden, Invalid, NotFound, Unauthenticated


class SignInRequired(Unauthenticated):
    message = "Please sign in again."


class WrongCredentials(Unauthenticated):
    message = "Email or password is incorrect."


class CurrentPasswordIncorrect(Unauthenticated):
    message = "Current password is incorrect."


class CsrfRejected(Forbidden):
    message = "Refresh the page and try again."


class TemporaryPasswordExpired(Forbidden):
    message = "Temporary password expired. Ask an office administrator for help."


class PersonalPasswordRequired(Forbidden):
    message = "Choose a personal password before entering the office."


class OfficeAccessEnded(Forbidden):
    message = "Your office access is no longer available."


class OfficeAccessUnavailable(Forbidden):
    message = "Office access unavailable."


class PasswordUnchanged(Invalid):
    message = "Choose a different new password."


class TemporaryPasswordReused(Invalid):
    message = "Choose a personal password different from the temporary password."


class AdministratorRequired(Forbidden):
    message = "Only office administrators can manage colleagues."


class ColleagueNotFound(NotFound):
    message = "Colleague not found."


class ActiveMembershipNotFound(NotFound):
    message = "Active office membership not found."


class EmailTaken(Conflict):
    message = "That email is already in use."


class LastAdministrator(Conflict):
    message = "Keep at least one office administrator."


class DeletionNotConfirmed(Invalid):
    message = "Confirm the account holder requested deletion."
