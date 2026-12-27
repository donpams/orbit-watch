"""Week 4 tests: the exported catalog and the fixture the browser test relies on."""

import json

import numpy as np

from orbit_watch.export_web import FIXTURE, KINDS, crosscheck_fixture, kind_of, latest_snapshot


def test_kinds():
    assert kind_of("FENGYUN 1C DEB", False) == "debris"
    assert kind_of("CZ-2C R/B", False) == "rocket"
    assert kind_of("STARLINK-1007", True) == "starlink"
    assert kind_of("STARLINK 1 DEB", False) == "debris"
    assert kind_of("ISS (ZARYA)", True) == "active"
    assert kind_of("COSMOS 926", False) == "other"


def test_latest_snapshot_sorts_by_date_then_time(tmp_path):
    for p in ("2026/12/31/2300", "2027/01/01/0510", "2027/01/01/1409"):
        f = tmp_path / f"{p}_active.csv.gz"
        f.parent.mkdir(parents=True, exist_ok=True)
        f.touch()
    day, stamp = latest_snapshot(tmp_path)
    assert day.parts[-3:] == ("2027", "01", "01") and stamp == "1409"


def test_browser_fixture_is_current():
    """If Python's propagation changes, the browser must be re-checked against it."""
    saved, now = json.loads(FIXTURE.read_text()), crosscheck_fixture()
    np.testing.assert_allclose(saved["r_km"], now["r_km"], atol=1e-4)
    assert len(now["catalog"]["id"]) == 5 and list(KINDS) == list(saved["catalog"]["kinds"])
