"""Every process writes one JSON object per log line to stdout."""

import logging
import logging.config
from datetime import UTC, datetime

import uvicorn.config
from conftest import json_lines

from office.logs import configure_logging


def test_configured_logging_writes_json_lines_to_stdout(capsys):
    def fail():
        raise RuntimeError("synthetic failure")

    configure_logging()
    logging.getLogger("office.example").info("run closed", extra={"run_id": "r-1"})
    try:
        fail()
    except RuntimeError:
        logging.getLogger("office.example").exception("step failed")

    closed, failed = json_lines(capsys.readouterr().out)
    assert datetime.fromisoformat(closed.pop("time")).tzinfo == UTC
    assert closed == {
        "level": "INFO",
        "logger": "office.example",
        "event": "run closed",
        "run_id": "r-1",
    }
    assert failed["level"] == "ERROR"
    assert failed["event"] == "step failed"
    assert failed["exception"].endswith("RuntimeError")
    assert "request_id" not in failed


def test_uvicorn_logs_as_json_and_its_access_log_stays_off(capsys):
    # uvicorn applies its own text logging before it imports office.main.
    logging.config.dictConfig(uvicorn.config.LOGGING_CONFIG)
    configure_logging()
    logging.getLogger("uvicorn.error").info(
        "Started server process [%d]", 7, extra={"color_message": "coloured copy"}
    )

    (started,) = json_lines(capsys.readouterr().out)
    assert started["logger"] == "uvicorn.error"
    assert started["event"] == "Started server process [7]"
    assert "color_message" not in started
    assert not logging.getLogger("uvicorn.access").hasHandlers()


def test_logged_exceptions_keep_frames_and_types_but_never_messages(json_logs):
    # Frames show source lines, so the values live in variables, as they do in real code.
    email, name = "colleague@example.com", "Test colleague"

    def look_up():
        raise KeyError(email)

    try:
        try:
            look_up()
        except KeyError as error:
            raise ValueError(f"{name} not found") from error
    except ValueError:
        logging.getLogger("office.example").exception("step failed")

    (failed,) = json_logs.lines()
    trace = failed["exception"]
    assert "in look_up" in trace
    assert "KeyError" in trace
    assert "direct cause" in trace
    assert trace.endswith("ValueError")
    assert email not in trace
    assert name not in trace


def test_non_ascii_values_are_written_as_is(capsys):
    configure_logging()
    logging.getLogger("office.example").info("Čaj — ready")

    (line,) = capsys.readouterr().out.splitlines()
    assert "Čaj — ready" in line
