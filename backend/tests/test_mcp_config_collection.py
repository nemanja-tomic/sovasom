import shutil
import subprocess
import sys
from pathlib import Path

import pytest

# Not marked repo_tooling: these guards must also run where tooling tests are deselected,
# such as the test image, because that is where the MCP configuration files are absent.
MCP_CONFIG_TESTS = Path(__file__).with_name("test_mcp_config.py")


def run_mcp_config_tests_without_config_files(tmp_path, *pytest_args):
    """Run a copy of test_mcp_config.py where its repository root holds no MCP configuration."""
    tests = tmp_path / "backend" / "tests"
    tests.mkdir(parents=True)
    shutil.copy(MCP_CONFIG_TESTS, tests)
    return subprocess.run(
        [sys.executable, "-m", "pytest", "-p", "no:cacheprovider", *pytest_args, str(tests)],
        cwd=tmp_path,
        capture_output=True,
        text=True,
        check=False,
    )


def test_collecting_mcp_config_tests_does_not_read_the_config_files(tmp_path):
    result = run_mcp_config_tests_without_config_files(tmp_path, "--collect-only", "-q")

    assert result.returncode == 0, result.stdout + result.stderr


def test_mcp_config_tests_fail_without_the_config_files(tmp_path):
    result = run_mcp_config_tests_without_config_files(tmp_path, "-q", "-rA")

    assert result.returncode == pytest.ExitCode.TESTS_FAILED, result.stdout + result.stderr
    assert "FileNotFoundError" in result.stdout
    assert "PASSED" not in result.stdout
    assert "SKIPPED" not in result.stdout
