"""The phone app's copies of the grade and state tables must match the server's."""

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_mobile_shared_tables_are_current():
    result = subprocess.run(
        [sys.executable, str(ROOT / "mobile" / "scripts" / "build-shared.py"), "--check"],
        capture_output=True, text=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr
