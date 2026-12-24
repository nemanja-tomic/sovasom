"""The heartbeat file the worker touches and the Compose healthcheck reads."""

from datetime import UTC, datetime, timedelta

from office.heartbeat import fresh, touch

START = datetime(2026, 12, 23, 9, 0, tzinfo=UTC)


def test_heartbeat_is_fresh_for_thirty_seconds_after_it_was_touched(tmp_path):
    heartbeat_path = tmp_path / "heartbeat"
    touch(heartbeat_path, START)

    assert fresh(heartbeat_path, START + timedelta(seconds=30))
    assert not fresh(heartbeat_path, START + timedelta(seconds=31))


def test_a_missing_heartbeat_is_not_fresh(tmp_path):
    assert not fresh(tmp_path / "heartbeat", START)
