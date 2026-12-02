"""Durable, leased delivery. External dispatch is deliberately at least once."""

import json
import uuid
from datetime import timedelta

from sqlalchemy import select

from office.accounts.models import Account, Installation, LoginSession, Membership
from office.notifications.models import Delivery, Preferences, Subscription
from office.runs.models import Run


def eligible(db, subscription, now):
    session = db.get(LoginSession, subscription.session_hash)
    if not session or session.revoked_at or session.expires_at <= now:
        return False
    account = db.get(Account, session.account_id)
    member = db.get(Membership, session.account_id)
    preferences = db.get(Preferences, session.account_id)
    return bool(
        account
        and account.enabled
        and not account.temporary_password_expires_at
        and member
        and member.active
        and (not preferences or preferences.new_runs)
    )


def enqueue_new_run(db, run, now):
    for subscription in db.scalars(select(Subscription)):
        session = db.get(LoginSession, subscription.session_hash)
        if session.account_id != run.runner_id and eligible(db, subscription, now):
            db.add(
                Delivery(
                    run_id=run.id,
                    subscription_id=subscription.id,
                    due_at=now,
                    expires_at=min(run.closes_at, now + timedelta(minutes=5)),
                )
            )


def deliver_pending(sessions, now, transport, *, limit=50, clock=None):
    """Claim durably before I/O; abandoned claims become available after one minute."""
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
            job.due_at = now + timedelta(minutes=1)
            job_id = job.id
            db.commit()
        with sessions() as db:
            # Same authorization serialization as announcement, preferences and revocation.
            db.scalar(select(Installation).where(Installation.id == 1).with_for_update())
            job = db.get(Delivery, job_id, with_for_update=True)
            if job is None or job.claim != claim or job.completed_at:
                continue
            if clock is not None:
                now = clock()
            subscription = db.get(Subscription, job.subscription_id)
            run = db.get(Run, job.run_id)
            if (
                job.expires_at <= now
                or job.attempts > 5
                or not subscription
                or not eligible(db, subscription, now)
                or not run
                or run.status != "accepting"
                or run.closes_at <= now
            ):
                job.completed_at = now
                db.commit()
                continue
            runner = db.get(Account, run.runner_id)
            payload = {
                "title": "New office run",
                "body": f"{runner.display_name}: {run.title}",
                "run_id": str(run.id),
                "closes_at": run.closes_at.isoformat(),
                "tag": f"new-run-{run.id}",
                "url": f"/?run={run.id}",
            }
            try:
                status = transport(
                    subscription, payload, max(1, int((job.expires_at - now).total_seconds()))
                )
            except Exception:
                # No endpoints, encryption keys or exception contents in logs.
                status = 503
            if status in (404, 410):
                db.delete(subscription)
            elif 200 <= status < 300 or (400 <= status < 500 and status != 429):
                job.completed_at = now
            elif job.attempts >= 5:
                job.completed_at = now
            else:
                job.due_at = min(job.expires_at, now + timedelta(seconds=2**job.attempts * 5))
            db.commit()


class WebPushTransport:
    def __init__(self, settings):
        self.settings = settings

    def __call__(self, subscription, payload, ttl):
        from pywebpush import WebPushException, webpush

        if not self.settings.vapid_private_key or not self.settings.vapid_subject:
            return 503
        key = self.settings.vapid_private_key.get_secret_value()
        if key.startswith("-----BEGIN"):
            key = "".join(key.splitlines()[1:-1])
        try:
            response = webpush(
                subscription_info={
                    "endpoint": subscription.endpoint,
                    "keys": {"p256dh": subscription.p256dh, "auth": subscription.auth},
                },
                data=json.dumps(payload),
                ttl=ttl,
                timeout=10,
                vapid_private_key=key,
                vapid_claims={"sub": self.settings.vapid_subject},
            )
            return response.status_code
        except WebPushException as error:
            return error.response.status_code if error.response is not None else 503
