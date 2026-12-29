from office.errors import Conflict, Unavailable


class NotificationsNotConfigured(Unavailable):
    message = "Notifications are not configured yet."


class SubscriptionInUse(Conflict):
    message = "This subscription belongs to another sign-in. Disable it first."
