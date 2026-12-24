import json
import re
import tomllib
from pathlib import Path

import pytest

pytestmark = pytest.mark.repo_tooling

ROOT = Path(__file__).resolve().parents[2]

# Codex settings this file knows how to mirror; a new one fails the parity test until handled.
CODEX_STDIO_KEYS = {"command", "args", "env_vars", "startup_timeout_sec", "tools"}
CODEX_HTTP_KEYS = {"url", "bearer_token_env_var", "http_headers"}
# Variables a server works without; Claude Code expands ${VAR:-} to an empty string when unset.
OPTIONAL_ENV_VARS = {"SONARQUBE_CA_CERT"}
# Codex waits this long for a server without startup_timeout_sec.
CODEX_DEFAULT_STARTUP_TIMEOUT_SEC = 10


def codex_servers():
    return tomllib.loads((ROOT / ".codex/config.toml").read_text())["mcp_servers"]


def claude_servers():
    return json.loads((ROOT / ".mcp.json").read_text())["mcpServers"]


def claude_settings():
    return json.loads((ROOT / ".claude/settings.json").read_text())


def codex_server_names(transport_key):
    return [name for name, server in codex_servers().items() if transport_key in server]


def env_reference(name):
    return f"${{{name}:-}}" if name in OPTIONAL_ENV_VARS else f"${{{name}}}"


def scanner_properties():
    lines = (ROOT / "sonar-project.properties").read_text().splitlines()
    return dict(line.split("=", 1) for line in lines if line.startswith("sonar.") and "=" in line)


SONARQUBE_CONFIGS = {"codex": codex_servers, "claude": claude_servers}


@pytest.fixture(params=SONARQUBE_CONFIGS)
def sonarqube_command(request):
    return SONARQUBE_CONFIGS[request.param]()["sonarqube"]["args"][-1]


def test_claude_and_codex_define_the_same_mcp_servers():
    assert claude_servers().keys() == codex_servers().keys()


# The server tests below read the configuration when they run, so collection needs no files.
def test_claude_stdio_servers_match_codex(subtests):
    codex_config, claude_config = codex_servers(), claude_servers()

    for name in codex_server_names("command"):
        with subtests.test(server=name):
            codex, claude = codex_config[name], claude_config[name]

            assert codex.keys() <= CODEX_STDIO_KEYS
            assert claude.keys() <= {"command", "args", "env"}
            assert claude["command"] == codex["command"]
            # Claude Code warns about whitespace around an argument, as in Codex's multiline script.
            assert claude["args"] == [argument.strip() for argument in codex["args"]]
            # Claude Code expands ${VAR} in args and Codex does not, so shell scripts use $VAR only.
            assert not any("${" in argument for argument in claude["args"])
            expected_env = {
                variable: env_reference(variable) for variable in codex.get("env_vars", [])
            }
            assert claude.get("env", {}) == expected_env


def test_claude_http_servers_match_codex(subtests):
    codex_config, claude_config = codex_servers(), claude_servers()

    for name in codex_server_names("url"):
        with subtests.test(server=name):
            codex, claude = codex_config[name], claude_config[name]

            assert codex.keys() <= CODEX_HTTP_KEYS
            assert claude == {
                "type": "http",
                "url": codex["url"],
                "headers": {
                    "Authorization": f"Bearer {env_reference(codex['bearer_token_env_var'])}",
                    **codex.get("http_headers", {}),
                },
            }


def test_claude_allows_the_mcp_tools_codex_approves():
    approved = {
        f"mcp__{name}__{tool}"
        for name, server in codex_servers().items()
        for tool, settings in server.get("tools", {}).items()
        if settings.get("approval_mode") == "approve"
    }

    allowed = claude_settings()["permissions"]["allow"]
    assert {rule for rule in allowed if rule.startswith("mcp__")} == approved


def test_claude_waits_as_long_as_codex_for_mcp_servers_to_start():
    longest = max(
        server.get("startup_timeout_sec", CODEX_DEFAULT_STARTUP_TIMEOUT_SEC)
        for server in codex_servers().values()
    )

    assert int(claude_settings()["env"]["MCP_TIMEOUT"]) == longest * 1000


def test_sonarqube_mcp_server_is_pinned_read_only_and_scoped_to_the_project(sonarqube_command):
    properties = scanner_properties()

    assert re.search(
        r"^\s*exec docker run \"\$@\" sonarsource/sonarqube-mcp:\d+(\.\d+)+$",
        sonarqube_command,
        re.M,
    )
    assert "-e SONARQUBE_READ_ONLY=true" in sonarqube_command
    assert f"-e SONARQUBE_ORG={properties['sonar.organization']}" in sonarqube_command
    assert f"-e SONARQUBE_PROJECT_KEY={properties['sonar.projectKey']}" in sonarqube_command
    toolsets_flag = re.search(r"-e SONARQUBE_TOOLSETS=(\S+)", sonarqube_command)
    assert toolsets_flag
    toolsets = toolsets_flag.group(1).split(",")
    assert "analysis" not in toolsets
    assert {"issues", "rules", "quality-gates", "security-hotspots"} <= set(toolsets)


def test_sonarqube_mcp_server_takes_the_token_from_the_environment_only(sonarqube_command):
    codex = codex_servers()["sonarqube"]

    assert codex["env_vars"] == ["SONAR_TOKEN", "SONARQUBE_CA_CERT"]
    assert "env" not in codex
    assert 'SONARQUBE_TOKEN="$SONAR_TOKEN"' in sonarqube_command
    assert "-e SONARQUBE_TOKEN " in sonarqube_command


def test_sonarqube_mcp_server_trusts_an_optional_corporate_root_certificate_with_the_pinned_image(
    sonarqube_command,
):
    images = set(re.findall(r"sonarsource/sonarqube-mcp:\S+?(?=\s|$)", sonarqube_command))

    assert len(images) == 1
    assert sonarqube_command.count("sonarsource/sonarqube-mcp:") == 2
    assert 'if [ -n "$SONARQUBE_CA_CERT" ]' in sonarqube_command
    assert '-v "$SONARQUBE_CA_CERT:/certs/root.pem:ro"' in sonarqube_command
