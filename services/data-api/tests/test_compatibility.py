import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize(
    ("legacy", "canonical"),
    [
        ("airport_api", "icerx_data.api.app"),
        ("airport_domain", "icerx_data.domain.coverage"),
        ("airport_provider", "icerx_data.providers.ourairports"),
        ("aviation_value_chain", "icerx_data.cli"),
    ],
)
def test_root_python_compatibility_warns_without_breaking_import(legacy, canonical):
    repository = Path(__file__).resolve().parents[3]
    command = [sys.executable, "-W", "always::DeprecationWarning", "-c",
               f"import {legacy}; import {canonical}"]
    process = subprocess.run(command, cwd=repository, check=True, capture_output=True,
                             text=True, timeout=15)
    assert f"use {canonical}" in process.stderr
    assert "Python package 2.0" in process.stderr
