"""DNS certificate transport, validation and host state use synthetic data only."""

import base64
import json
import runpy
import ssl
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock

import pytest

REPO = Path(__file__).resolve().parents[2]


@pytest.fixture
def controller(monkeypatch):
    monkeypatch.syspath_prepend(str(REPO / "scripts"))
    return runpy.run_path(str(REPO / "scripts/certificates.py"))


def test_controller_passes_credentials_by_name_and_sends_pem_over_stdin(controller, monkeypatch):
    transfer = Mock()
    transfer.config = {"directory": "/srv/fictional office"}
    transfer.remote.return_value = SimpleNamespace(stdout=b"")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "synthetic-access-key")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "synthetic-secret-key")

    def certbot(args, **kwargs):
        assert "synthetic-secret-key" not in args
        assert "AWS_SECRET_ACCESS_KEY" in args
        config = Path(next(arg for arg in args if arg.endswith(":/etc/letsencrypt")).split(":")[0])
        live = config / "live/office"
        live.mkdir(parents=True)
        (live / "fullchain.pem").write_text("synthetic certificate")
        (live / "privkey.pem").write_text("synthetic private key")

    monkeypatch.setattr(subprocess, "run", certbot)
    controller["renew"](transfer, "office.example.com")
    calls = transfer.remote.call_args_list
    assert len(calls) == 2
    command = calls[1].args[0]
    assert "synthetic private key" not in command
    assert "'/srv/fictional office/current'" in command
    payload = json.loads(calls[1].kwargs["input"])
    assert payload["key"] == "synthetic private key"
    assert payload["certificate"] == "synthetic certificate"
    assert base64.b64decode(payload["state"])


def test_controller_failure_does_not_install_partial_certificate(controller, monkeypatch):
    transfer = Mock()
    transfer.config = {"directory": "/srv/office"}
    transfer.remote.return_value = SimpleNamespace(stdout=b"")
    monkeypatch.setattr(subprocess, "run", Mock(side_effect=RuntimeError("DNS denied")))
    with pytest.raises(RuntimeError, match="DNS denied"):
        controller["renew"](transfer, "office.example.com")
    assert transfer.remote.call_count == 1


def test_invalid_pem_preserves_active_certificate_and_acme_state(tmp_path):
    tls = tmp_path / "tls/served"
    tls.mkdir(parents=True)
    (tls / "current").symlink_to("previous")
    state = tmp_path / "tls/acme.tar.gz"
    state.write_bytes(b"previous account")
    install = runpy.run_path(str(REPO / "scripts/certificates-host.py"))["install"]
    with pytest.raises(ssl.SSLError):
        install(tmp_path, {"certificate": "invalid", "key": "invalid", "state": ""})
    assert (tls / "current").readlink() == Path("previous")
    assert state.read_bytes() == b"previous account"


def test_host_install_and_export_keep_account_state_outside_served_mount(tmp_path, monkeypatch):
    module = runpy.run_path(str(REPO / "scripts/certificates-host.py"))
    monkeypatch.setattr(ssl, "SSLContext", Mock())
    monkeypatch.setattr(subprocess, "run", Mock())
    module["install"](
        tmp_path,
        {
            "certificate": "synthetic certificate",
            "key": "synthetic key",
            "state": base64.b64encode(b"private ACME state").decode(),
        },
    )
    current = tmp_path / "tls/served/current"
    assert (current / "privkey.pem").read_text() == "synthetic key"
    assert not (current.parent / "acme.tar.gz").exists()
    # Run the real process boundary for exporting persisted renewal state.
    result = subprocess.Popen(
        [
            sys.executable,
            str(REPO / "scripts/certificates-host.py"),
            "--root",
            str(tmp_path),
            "export",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    stdout, stderr = result.communicate()
    assert result.returncode == 0, stderr
    assert stdout == b"private ACME state"


def test_host_refuses_certificate_work_during_maintenance(tmp_path):
    (tmp_path / "maintenance").touch()
    result = subprocess.run(
        [
            sys.executable,
            str(REPO / "scripts/certificates-host.py"),
            "--root",
            str(tmp_path),
            "export",
        ],
        capture_output=True,
    )
    assert result.returncode != 0
    assert not (tmp_path / "tls").exists()


def test_reload_failure_restores_previous_certificate_pointer(tmp_path, monkeypatch):
    tls = tmp_path / "tls/served"
    tls.mkdir(parents=True)
    (tls / "current").symlink_to("previous")
    (tmp_path / "active.json").write_text("{}")
    module = runpy.run_path(str(REPO / "scripts/certificates-host.py"))
    monkeypatch.setattr(ssl, "SSLContext", Mock())
    monkeypatch.setattr(
        subprocess, "run", Mock(side_effect=subprocess.CalledProcessError(1, "caddy"))
    )
    with pytest.raises(subprocess.CalledProcessError):
        module["install"](
            tmp_path,
            {
                "certificate": "synthetic certificate",
                "key": "synthetic key",
                "state": base64.b64encode(b"private ACME state").decode(),
            },
        )
    assert (tls / "current").readlink() == Path("previous")


def test_controller_failure_prints_only_a_fixed_message(tmp_path):
    config = tmp_path / "controller.json"
    config.write_text("synthetic-secret-not-json")
    result = subprocess.run(
        [
            sys.executable,
            str(REPO / "scripts/certificates.py"),
            "--config",
            str(config),
            "--hostname",
            "office.example.com",
        ],
        capture_output=True,
        text=True,
    )
    assert result.returncode == 1
    assert result.stderr == (
        "Certificate renewal failed; inspect private controller/host configuration.\n"
    )
