"""The guarded loop both workers share, driven with fake steps, sleep and clock."""

from datetime import UTC, datetime, timedelta

import pytest

from office.worker_loop import loop

START = datetime(2026, 12, 23, 9, 0, tzinfo=UTC)


class Stop(BaseException):
    """Ends a test's loop from inside its fake sleep."""


class Driver:
    """Fake clock and sleep; sleeping advances the clock and stops the loop after ``ticks``."""

    def __init__(self, ticks):
        self.now = START
        self.ticks = ticks
        self.sleeps: list[float] = []

    def clock(self):
        return self.now

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += timedelta(seconds=seconds)
        if len(self.sleeps) == self.ticks:
            raise Stop


def failing_on(ticks, calls):
    """A step that raises on the given 1-based calls and records each call's time."""

    def step(now):
        calls.append(now)
        if len(calls) in ticks:
            raise RuntimeError("step failed")

    return step


def succeeding(calls):
    return failing_on(set(), calls)


def run(steps, driver, heartbeat_path):
    with pytest.raises(Stop):
        loop(steps, heartbeat_path=heartbeat_path, sleep=driver.sleep, clock=driver.clock)


@pytest.mark.parametrize("broken", ["close due runs", "deliver pending pushes"])
def test_a_failing_step_does_not_stop_the_other_step_in_the_same_tick(broken, json_logs, tmp_path):
    calls = {"close due runs": [], "deliver pending pushes": []}
    steps = {
        name: failing_on({1, 2}, made) if name == broken else succeeding(made)
        for name, made in calls.items()
    }

    run(steps, Driver(ticks=2), tmp_path / "heartbeat")

    assert all(made == [START, START + timedelta(seconds=2)] for made in calls.values())
    failures = json_logs.events("worker step failed")
    assert [line["step"] for line in failures] == [broken, broken]
    assert all("RuntimeError" in line["exception"] for line in failures)
    assert all(line["level"] == "ERROR" for line in failures)


def test_failing_ticks_double_the_delay_up_to_the_cap_and_a_success_resets_it(tmp_path):
    driver = Driver(ticks=9)

    run({"close due runs": failing_on(set(range(1, 8)), [])}, driver, tmp_path / "heartbeat")

    assert driver.sleeps == [2, 4, 8, 16, 30, 30, 30, 1, 1]


def test_a_successful_tick_sleeps_one_second(tmp_path):
    driver = Driver(ticks=3)

    run({"close due runs": succeeding([])}, driver, tmp_path / "heartbeat")

    assert driver.sleeps == [1, 1, 1]


def test_heartbeat_is_touched_only_after_a_tick_in_which_every_step_succeeded(tmp_path):
    heartbeat_path = tmp_path / "heartbeat"
    found = []

    def deliver(_now):
        found.append(heartbeat_path.stat().st_mtime if heartbeat_path.exists() else None)

    # Ticks: fail, succeed, fail, succeed.
    driver = Driver(ticks=4)
    run(
        {"close due runs": failing_on({1, 3}, []), "deliver pending pushes": deliver},
        driver,
        heartbeat_path,
    )

    second_tick = START + timedelta(seconds=2)
    fourth_tick = START + timedelta(seconds=5)
    assert driver.sleeps == [2, 1, 2, 1]
    assert found == [None, None, second_tick.timestamp(), second_tick.timestamp()]
    assert heartbeat_path.stat().st_mtime == fourth_tick.timestamp()


@pytest.mark.parametrize("interrupt", [KeyboardInterrupt, SystemExit])
def test_interrupts_from_a_step_end_the_loop(interrupt, tmp_path):
    def step(_now):
        raise interrupt

    driver = Driver(ticks=3)
    with pytest.raises(interrupt):
        loop(
            {"close due runs": step},
            heartbeat_path=tmp_path / "heartbeat",
            sleep=driver.sleep,
            clock=driver.clock,
        )

    assert driver.sleeps == []


def test_a_heartbeat_that_cannot_be_written_backs_off_without_ending_the_loop(json_logs, tmp_path):
    driver = Driver(ticks=3)

    run({"close due runs": succeeding([])}, driver, tmp_path / "missing" / "heartbeat")

    assert driver.sleeps == [2, 4, 8]
    assert [line["step"] for line in json_logs.events("worker step failed")] == ["heartbeat"] * 3
