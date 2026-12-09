import re
import tomllib
from pathlib import Path

import pytest

pytestmark = pytest.mark.repo_tooling

ROOT = Path(__file__).resolve().parents[2]


def sonarqube_server():
    config = tomllib.loads((ROOT / ".codex/config.toml").read_text())
    return config["mcp_servers"]["sonarqube"]


def docker_args():
    return sonarqube_server()["args"][-1]


def scanner_properties():
    lines = (ROOT / "sonar-project.properties").read_text().splitlines()
    return dict(line.split("=", 1) for line in lines if line.startswith("sonar.") and "=" in line)


def test_sonarqube_mcp_server_is_pinned_read_only_and_scoped_to_the_project():
    server = sonarqube_server()
    properties = scanner_properties()
    command = server["args"][-1]

    assert re.search(
        r"^\s*exec docker run \"\$@\" sonarsource/sonarqube-mcp:\d+(\.\d+)+$", command, re.M
    )
    assert "-e SONARQUBE_READ_ONLY=true" in command
    assert f"-e SONARQUBE_ORG={properties['sonar.organization']}" in command
    assert f"-e SONARQUBE_PROJECT_KEY={properties['sonar.projectKey']}" in command
    toolsets = re.search(r"-e SONARQUBE_TOOLSETS=(\S+)", command).group(1).split(",")
    assert "analysis" not in toolsets
    assert {"issues", "rules", "quality-gates", "security-hotspots"} <= set(toolsets)


def test_sonarqube_mcp_server_takes_the_token_from_the_environment_only():
    server = sonarqube_server()
    command = docker_args()

    assert server["env_vars"] == ["SONAR_TOKEN", "SONARQUBE_CA_CERT"]
    assert 'SONARQUBE_TOKEN="$SONAR_TOKEN"' in command
    assert "-e SONARQUBE_TOKEN " in command
    assert "env" not in server


def test_sonarqube_mcp_server_trusts_an_optional_corporate_root_certificate_with_the_pinned_image():
    command = docker_args()
    images = set(re.findall(r"sonarsource/sonarqube-mcp:\S+?(?=\s)", command))

    assert len(images) == 1
    assert 'if [ -n "$SONARQUBE_CA_CERT" ]' in command
    assert '-v "$SONARQUBE_CA_CERT:/certs/root.pem:ro"' in command
