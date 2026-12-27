"""Export the newest archived snapshot for the 3D viewer.

    python -m orbit_watch.export_web ../orbit-watch-data/snapshots

Writes web/public/data/catalog.json: orbital elements and a type for every LEO
object, stored as columns (much smaller than one object per satellite). The
browser runs SGP4 on these itself, so time can be scrubbed without a server.

The file holds CelesTrak elements, so it is git-ignored for now.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
from pathlib import Path

from .propagate import (Catalog, build_catalog, gmst_rad, julian_dates, leo_only, load_snapshot,
                        propagate)

KINDS = ("active", "starlink", "debris", "rocket", "other")

FIXTURE = Path(__file__).parents[2] / "web/tests/fixtures/crosscheck.json"

# OMM field -> (column name in the JSON, type)
COLUMNS = {
    "NORAD_CAT_ID": ("id", int), "OBJECT_NAME": ("name", str), "OBJECT_ID": ("intl", str),
    "EPOCH": ("epoch", str), "MEAN_MOTION": ("n", float), "ECCENTRICITY": ("e", float),
    "INCLINATION": ("i", float), "RA_OF_ASC_NODE": ("raan", float),
    "ARG_OF_PERICENTER": ("argp", float), "MEAN_ANOMALY": ("ma", float), "BSTAR": ("bstar", float),
}


def kind_of(name: str, is_active: bool) -> str:
    n = name.upper()
    if " DEB" in n:
        return "debris"
    if "R/B" in n:
        return "rocket"
    if n.startswith("STARLINK"):
        return "starlink"
    return "active" if is_active else "other"


def latest_snapshot(root: str | Path) -> tuple[Path, str]:
    """Newest (day folder, HHMM stamp) that has an active-satellite file."""
    files = sorted(Path(root).glob("*/*/*/*_active.csv.gz"))   # paths sort by date, then time
    if not files:
        raise FileNotFoundError(f"no snapshots under {root}")
    return files[-1].parent, files[-1].name.split("_")[0]


def to_columns(cat: Catalog, active_ids: set[int], snapshot_utc: dt.datetime) -> dict:
    out: dict = {"snapshot_utc": snapshot_utc.isoformat(), "source": "CelesTrak", "kinds": KINDS}
    for field, (col, typ) in COLUMNS.items():
        out[col] = [typ(r[field]) for r in cat.rows]
    out["kind"] = [KINDS.index(kind_of(r["OBJECT_NAME"], int(r["NORAD_CAT_ID"]) in active_ids))
                   for r in cat.rows]
    return out


# ---------------------------------------------------------------- Python-vs-browser check

# Invented orbits covering the cases that matter: (name, alt-ish mean motion, e, i, bstar)
_CHECK_ORBITS = [
    ("LOW DRAGGY", 15.90, 0.0008, 51.6, 3e-4), ("STARLINK-LIKE", 15.06, 0.0001, 53.0, 1e-4),
    ("SUN-SYNC", 14.57, 0.0012, 98.2, 5e-5), ("ECCENTRIC", 10.82, 0.186, 34.3, 3e-5),
    ("DEEP SPACE", 2.01, 0.700, 63.4, 1e-5),
]


def crosscheck_fixture() -> dict:
    """Positions from Python's SGP4 that web/tests/orbits.test.js must reproduce."""
    rows = [{"NORAD_CAT_ID": str(90000 + k), "OBJECT_NAME": name, "OBJECT_ID": "2026-001A",
             "EPOCH": "2026-12-26T09:41:07.123456", "MEAN_MOTION": n, "ECCENTRICITY": e,
             "INCLINATION": i, "RA_OF_ASC_NODE": 40.0 + 60 * k, "ARG_OF_PERICENTER": 75.0,
             "MEAN_ANOMALY": 200.0, "BSTAR": b, "MEAN_MOTION_DOT": 0, "MEAN_MOTION_DDOT": 0}
            for k, (name, n, e, i, b) in enumerate(_CHECK_ORBITS)]
    cat = build_catalog(rows)
    start = dt.datetime(2026, 12, 26, 12, tzinfo=dt.timezone.utc)
    times = [start + dt.timedelta(hours=h) for h in (0, 1.5, 24, 72)]
    err, r, v = propagate(cat, times)
    assert (err == 0).all()
    return {"catalog": to_columns(cat, set(), start), "times": [t.isoformat() for t in times],
            "r_km": r.round(6).tolist(), "v_km_s": v.round(9).tolist(),
            "gmst_rad": gmst_rad(*julian_dates(times)).round(9).tolist()}


def _cli() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("snapshots", help="e.g. ../orbit-watch-data/snapshots")
    ap.add_argument("--out", default="web/public/data/catalog.json")
    ap.add_argument("--fixture", action="store_true", help="also rewrite the browser test fixture")
    a = ap.parse_args()
    if a.fixture:
        FIXTURE.parent.mkdir(parents=True, exist_ok=True)
        FIXTURE.write_text(json.dumps(crosscheck_fixture(), indent=1), encoding="utf-8")

    day, stamp = latest_snapshot(a.snapshots)
    y, m, d = (int(p) for p in day.parts[-3:])
    when = dt.datetime(y, m, d, int(stamp[:2]), int(stamp[2:]), tzinfo=dt.timezone.utc)
    cat = leo_only(load_snapshot(day, stamp))
    err, _, _ = propagate(cat, [when])
    ok = [k for k in range(len(cat)) if err[k, 0] == 0]
    cat = Catalog([cat.rows[k] for k in ok], [cat.sats[k] for k in ok])

    active = set(load_snapshot(day, stamp, sets=("active",)).norad_ids.tolist())
    data = to_columns(cat, active, when)
    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")

    print(f"snapshot {when:%Y-%m-%d %H:%M} UTC -> {out} ({out.stat().st_size/1e6:.1f} MB)")
    for i, k in enumerate(KINDS):
        print(f"  {k:9s} {data['kind'].count(i):6d}")


if __name__ == "__main__":
    _cli()
