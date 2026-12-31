"""Durable, leased delivery. External dispatch is deliberately at least once."""

import json
import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol, cast

from sqlalchemy import delete, select
from sqlalchemy.orm import Session, sessionmaker

from office import constants
from office.accounts.access import has_office_access, take_office_lock
from office.accounts.models import Account, LoginSession
from office.notifications.models import ClosingReminder, Delivery, Preferences, Subscription
from office.requests.models import SubmittedRequest
from office.runs.models import Run, RunStatus

logger = logging.getLogger(__name__)


class PushResponse(Protocol):
    """The part of pywebpush's HTTP response that delivery reads."""

    status_code: int


@dataclass(frozen=True)
class Target:
    """The device a push goes to, copied from its `Subscription`."""

    id: uuid.UUID
    endpoint: str
    p256dh: str
    auth: str


@dataclass(frozen=True)
class Push:
    """A checked delivery, copied so that sending it needs no database connection."""

    delivery_id: uuid.UUID
    claim: uuid.UUID
    category: str
    attempt: int
    expires_at: datetime
    target: Target
    payload: dict[str, str]


def eligible(
    db: Session, subscription: Subscription, now: datetime, category: str = "new_runs"
) -> bool:
    """Whether the device's owner has office access and wants messages of this category."""
    if not has_office_access(db, subscription.session_hash, now):
        return False
    session = db.get_one(LoginSession, subscription.session_hash)
    preferences = db.get(Preferences, session.account_id)
    return not preferences or getattr(preferences, category)


def enqueue_new_run(db, run, now):
    for subscription in db.scalars(select(Subscription)):
        session = db.get(LoginSession, subscription.session_hash)
        if session.account_id != run.runner_id and eligible(db, subscription, now):
            db.add(
                Delivery(
                    run_id=run.id,
                    subscription_id=subscription.id,
                    due_at=now,
                    expires_at=min(run.closes_at, now + constants.PUSH_EXPIRY),
                )
            )


def enqueue_joined_update(db, run, now, event_type, actor_id):
    recipients = set(
        db.scalars(select(SubmittedRequest.account_id).where(SubmittedRequest.run_id == run.id))
    )
    if event_type == "cancelled":
        recipients.add(run.runner_id)
    recipients.discard(actor_id)
    for subscription in db.scalars(select(Subscription)):
        session = db.get(LoginSession, subscription.session_hash)
        if (
            session
            and session.account_id in recipients
            and eligible(db, subscription, now, "joined_updates")
        ):
            db.add(
                Delivery(
                    run_id=run.id,
                    subscription_id=subscription.id,
                    category="joined_updates",
                    event_key=str(run.revision),
                    event_type=event_type,
                    due_at=now,
                    expires_at=now + constants.PUSH_EXPIRY,
                )
            )


def follow_deadline(reminder: Delivery, run: Run, now: datetime) -> None:
    """Set when a closing reminder is sent and expires from the run's current deadline."""
    reminder.due_at = max(now, run.closes_at - constants.CLOSING_REMINDER_LEAD)
    reminder.expires_at = run.closes_at


def reschedule_closing_reminders(db: Session, run: Run, now: datetime) -> None:
    """Move the run's waiting reminders to its new deadline, even those already tried.

    `reconcile_reminders` skips tried reminders, so a failed and postponed one would not move.
    """
    for delivery in db.scalars(
        select(Delivery)
        .where(
            Delivery.run_id == run.id,
            Delivery.category == "closing_reminders",
            Delivery.completed_at.is_(None),
        )
        .with_for_update()
    ):
        follow_deadline(delivery, run, now)


def reconcile_reminders(sessions, now):
    """Recompute unsent due times from current deadlines under the office lock.

    No snapshot of future eligibility is persisted. The durable decision survives
    subscription removal and extension, while per-device jobs retain leased retries.
    """
    with sessions.begin() as db:
        take_office_lock(db)
        for job in db.scalars(
            select(Delivery)
            .where(
                Delivery.category == "closing_reminders",
                Delivery.completed_at.is_(None),
                Delivery.attempts == 0,
            )
            .with_for_update()
        ):
            run = db.get(Run, job.run_id)
            if run and run.status == RunStatus.ACCEPTING:
                follow_deadline(job, run, now)
        for run in db.scalars(select(Run).where(Run.status == RunStatus.ACCEPTING)):
            if run.closes_at <= now or run.closes_at - constants.CLOSING_REMINDER_LEAD > now:
                continue
            # Initially short runs skip reminders; a deadline edit may enable one.
            if not run.reminders_enabled:
                continue
            recipients = {}
            for subscription in db.scalars(select(Subscription)):
                session = db.get(LoginSession, subscription.session_hash)
                if (
                    session
                    and session.account_id != run.runner_id
                    and eligible(db, subscription, now, "closing_reminders")
                ):
                    recipients.setdefault(session.account_id, []).append(subscription)
            for account_id, devices in recipients.items():
                if db.get(ClosingReminder, (run.id, account_id)):
                    continue
                if db.scalar(
                    select(SubmittedRequest.id).where(
                        SubmittedRequest.run_id == run.id,
                        SubmittedRequest.account_id == account_id,
                    )
                ):
                    continue
                db.add(ClosingReminder(run_id=run.id, account_id=account_id, enqueued_at=now))
                for subscription in devices:
                    db.add(
                        Delivery(
                            run_id=run.id,
                            subscription_id=subscription.id,
                            category="closing_reminders",
                            due_at=now,
                            expires_at=run.closes_at,
                        )
                    )


def deliver_pending(sessions, now, transport, *, limit=50, clock=None):  # noqa: C901
    """Claim and check each due delivery, send it without the office lock, then save the result.

    Everything is saved before sending. An abandoned claim becomes available after the retry delay.
    See docs/reference/notifications.md.
    """
    reconcile_reminders(sessions, now)
    for _ in range(limit):
        if clock is not None:
            now = clock()
        with sessions() as db:
            job = db.scalar(
                select(Delivery)
                .where(
                    Delivery.completed_at.is_(None),
                    Delivery.due_at <= now,
                )
                .order_by(Delivery.due_at)
                .with_for_update(skip_locked=True)
                .limit(1)
            )
            if job is None:
                break
            job.claim = claim = uuid.uuid4()
            job.attempts += 1
            job.due_at = now + constants.DELIVERY_RETRY_DELAY
            job_id = job.id
            db.commit()
        with sessions() as db:
            # Same authorization serialization as announcement, preferences and revocation.
            take_office_lock(db)
            job = claimed_delivery(db, job_id, claim)
            if job is None:
                continue
            if clock is not None:
                now = clock()
            subscription = db.get(Subscription, job.subscription_id)
            run = db.get(Run, job.run_id)
            if (
                (job.expires_at <= now and job.category != "closing_reminders")
                or job.attempts > constants.MAX_DELIVERY_ATTEMPTS
                or not subscription
                or not eligible(db, subscription, now, job.category)
                or not run
                or (
                    job.category != "joined_updates"
                    and (run.status != RunStatus.ACCEPTING or run.closes_at <= now)
                )
            ):
                job.completed_at = now
                db.commit()
                continue
            if job.category == "joined_updates":
                expected = {
                    "deadline": RunStatus.ACCEPTING,
                    "closed": RunStatus.SHOPPING,
                    "collected": RunStatus.COLLECTED,
                    "cancelled": RunStatus.CANCELLED,
                }
                session = db.get(LoginSession, subscription.session_hash)
                submitted = db.scalar(
                    select(SubmittedRequest).where(
                        SubmittedRequest.run_id == run.id,
                        SubmittedRequest.account_id == session.account_id,
                    )
                )
                if (
                    run.status != expected.get(job.event_type)
                    or (
                        job.event_type == "deadline"
                        and (str(run.revision) != job.event_key or run.closes_at <= now)
                    )
                    or (not submitted and job.event_type != "cancelled")
                ):
                    job.completed_at = now
                    db.commit()
                    continue
            if job.category == "closing_reminders":
                session = db.get(LoginSession, subscription.session_hash)
                submitted = db.scalar(
                    select(SubmittedRequest.id).where(
                        SubmittedRequest.run_id == run.id,
                        SubmittedRequest.account_id == session.account_id,
                    )
                )
                if submitted:
                    job.completed_at = now
                    db.commit()
                    continue
                if run.closes_at - constants.CLOSING_REMINDER_LEAD > now:
                    job.attempts -= 1
                    job.claim = None
                    job.due_at = run.closes_at - constants.CLOSING_REMINDER_LEAD
                    job.expires_at = run.closes_at
                    db.commit()
                    continue
                job.expires_at = run.closes_at
            payload = {
                "title": "New office run",
                "body": run.title,
                "run_id": str(run.id),
                "closes_at": run.closes_at.isoformat(),
                "tag": f"new-run-{run.id}",
                "url": f"/?run={run.id}",
            }
            if job.category == "new_runs":
                runner = db.get(Account, run.runner_id)
                payload["body"] = f"{runner.display_name}: {run.title}"
            elif job.category == "closing_reminders":
                payload.update(
                    title="Requests closing soon", body=run.title, tag=f"closing-reminder-{run.id}"
                )
            elif job.category == "joined_updates":
                titles: dict[str | None, str] = {
                    "deadline": "Closing deadline changed",
                    "closed": "Requests closed early",
                    "collected": "Items collected",
                    "cancelled": "Run cancelled",
                }
                payload.update(
                    title=titles[job.event_type],
                    body=run.title,
                    tag=f"joined-{run.id}-{job.event_key}",
                )
                if job.event_type == "collected":
                    from office.requests.models import RequestLine

                    unavailable = db.scalar(
                        select(RequestLine.id)
                        .join(SubmittedRequest)
                        .where(
                            SubmittedRequest.run_id == run.id,
                            SubmittedRequest.account_id == session.account_id,
                            RequestLine.unavailable_quantity > 0,
                        )
                        .limit(1)
                    )
                    if unavailable:
                        payload["body"] = "Some items were unavailable"
            # The wait for the lock used up part of the claim. Sending gets the full time again.
            job.due_at = now + constants.DELIVERY_RETRY_DELAY
            push = Push(
                delivery_id=job.id,
                claim=claim,
                category=job.category,
                attempt=job.attempts,
                expires_at=job.expires_at,
                target=Target(
                    id=subscription.id,
                    endpoint=subscription.endpoint,
                    p256dh=subscription.p256dh,
                    auth=subscription.auth,
                ),
                payload=payload,
            )
            db.commit()
        save_result(sessions, push, dispatch(transport, push, now), now)


def claimed_delivery(db: Session, delivery_id: uuid.UUID, claim: uuid.UUID) -> Delivery | None:
    """Lock and return the delivery, or None if it is gone, completed or has another claim."""
    job = db.get(Delivery, delivery_id, with_for_update=True)
    if job is None or job.claim != claim or job.completed_at:
        return None
    return job


def save_result(
    sessions: sessionmaker[Session], push: Push, status: int, sent_at: datetime
) -> None:
    """Save the push service's answer, unless the delivery is gone or no longer this worker's.

    Deleting an account locks the same rows in another order, so this takes the office lock too.
    """
    with sessions.begin() as db:
        take_office_lock(db)
        job = claimed_delivery(db, push.delivery_id, push.claim)
        if job is None:
            return
        if status in (404, 410):
            db.execute(delete(Subscription).where(Subscription.id == push.target.id))
        elif (
            200 <= status < 300
            or (400 <= status < 500 and status != 429)
            or push.attempt >= constants.MAX_DELIVERY_ATTEMPTS
        ):
            job.completed_at = sent_at
        else:
            backoff = constants.DELIVERY_BACKOFF_BASE * 2**push.attempt
            job.due_at = min(job.expires_at, sent_at + backoff)


def dispatch(transport: Callable[..., int], push: Push, now: datetime) -> int:
    """Send one push for the rest of its useful life; return the push service's status.

    A transport error counts as status 503. Any failure is logged with the delivery ID,
    category and status or exception class only: an exception's text can hold the endpoint URL,
    so neither it nor the payload is logged.
    """
    ttl = max(1, int((push.expires_at - now).total_seconds()))
    fields = {
        "delivery_id": push.delivery_id,
        "category": push.category,
        "attempt": push.attempt,
    }
    try:
        status = transport(push.target, push.payload, ttl)
    except Exception as error:  # noqa: BLE001 - retry as 503; the text can hold the endpoint
        logger.warning("push failed", extra={**fields, "error": type(error).__name__})
        return 503
    if not 200 <= status < 300:
        logger.warning("push failed", extra={**fields, "status": status})
    return status


class WebPushTransport:
    def __init__(self, settings):
        self.settings = settings

    def __call__(self, target: Target, payload: dict[str, str], ttl: int) -> int:
        from pywebpush import WebPushException, webpush

        if not self.settings.vapid_private_key or not self.settings.vapid_subject:
            return 503
        key = self.settings.vapid_private_key.get_secret_value()
        if key.startswith("-----BEGIN"):
            key = "".join(key.splitlines()[1:-1])
        try:
            response = webpush(
                subscription_info={
                    "endpoint": target.endpoint,
                    "keys": {"p256dh": target.p256dh, "auth": target.auth},
                },
                data=json.dumps(payload),
                ttl=ttl,
                timeout=10,
                vapid_private_key=key,
                vapid_claims={"sub": self.settings.vapid_subject},
            )
            # webpush is typed to return a string or a response, but it returns
            # a string only in curl mode, which this call doesn't use.
            return cast(PushResponse, response).status_code
        except WebPushException as error:
            return error.response.status_code if error.response is not None else 503
