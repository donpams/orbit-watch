"""Load CelesTrak OMM snapshots and propagate them with SGP4.

Frames:
- SGP4 outputs positions in TEME (True Equator, Mean Equinox), km and km/s.
- teme_to_ecef() rotates TEME into an Earth-fixed frame for display (lat/lon/alt).
  It ignores polar motion (a ~10 m effect), which is fine for a viewer and for
  screening, but not for precise work.
"""

from __future__ import annotations

import csv
import datetime as dt
import gzip
import io
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from sgp4 import omm
from sgp4.api import Satrec, SatrecArray, WGS72

EARTH_RADIUS_KM = 6378.135  # WGS72, the constants SGP4 elements are fitted with
MU_KM3_S2 = 398600.8        # WGS72
LEO_PERIGEE_MAX_KM = 2000.0

# GP data sets that make up one catalog snapshot (SupGP is kept separate: it is
# operator data used as "truth" for the error model, not part of the catalog).
# Snapshots before 2026-12-27 have only four debris clouds; later ones have all
# named debris and rocket bodies plus analyst objects. Missing files are skipped.
GP_SETS = ("active", "debris", "rocket-bodies", "analyst",
           "fengyun-1c-debris", "cosmos-2251-debris",
           "iridium-33-debris", "cosmos-1408-debris")
MAX_SATREC_ID = 339999      # the sgp4 library refuses larger catalog numbers


@dataclass
class Catalog:
    rows: list[dict]          # raw OMM fields, one dict per object
    sats: list[Satrec]        # SGP4 objects, same order as rows

    @property
    def norad_ids(self) -> np.ndarray:
        return np.array([int(r["NORAD_CAT_ID"]) for r in self.rows])

    @property
    def names(self) -> list[str]:
        return [r["OBJECT_NAME"] for r in self.rows]

    def __len__(self) -> int:
        return len(self.rows)


# ---------------------------------------------------------------- loading

def read_omm_csv(path: str | Path) -> list[dict]:
    """Read an OMM CSV file (plain or .gz) into a list of field dicts."""
    path = Path(path)
    opener = gzip.open if path.suffix == ".gz" else open
    with opener(path, "rt", encoding="utf-8") as f:
        return list(omm.parse_csv(f))


def parse_omm_csv_text(text: str) -> list[dict]:
    return list(omm.parse_csv(io.StringIO(text)))


_OPTIONAL_DEFAULTS = {"CLASSIFICATION_TYPE": "U", "OBJECT_ID": "", "EPHEMERIS_TYPE": "0",
                      "ELEMENT_SET_NO": "0", "REV_AT_EPOCH": "0", "MEAN_MOTION_DDOT": "0"}


def _init_satrec(r: dict) -> Satrec:
    """omm.initialize, tolerant of bookkeeping fields that some feeds (e.g. SupGP) leave blank."""
    fields = dict(r)
    for k, default in _OPTIONAL_DEFAULTS.items():
        if not str(fields.get(k, "")).strip():
            fields[k] = default
    if "." not in fields["EPOCH"]:          # SGP4's parser wants fractional seconds
        fields["EPOCH"] += ".000000"
    if int(fields["NORAD_CAT_ID"]) > MAX_SATREC_ID:
        fields["NORAD_CAT_ID"] = "0"        # a label only; the real ID stays in Catalog.rows
    sat = Satrec()
    omm.initialize(sat, fields)
    return sat


def latest_per_object(rows: list[dict]) -> dict[str, dict]:
    latest: dict[str, dict] = {}
    for r in rows:
        key = r["NORAD_CAT_ID"]
        if key not in latest or r["EPOCH"] > latest[key]["EPOCH"]:
            latest[key] = r  # ISO epochs compare correctly as strings
    return latest


def build_catalog(rows: list[dict], override: list[dict] | None = None) -> Catalog:
    """Turn OMM rows into Satrec objects, one per NORAD ID (latest epoch).

    `override` rows (e.g. operator SupGP data) replace the GP row for any object
    they cover, whatever the epochs.
    """
    latest = latest_per_object(rows)
    if override:
        for key, r in latest_per_object(override).items():
            if key in latest:
                latest[key] = {**r, "OBJECT_NAME": latest[key]["OBJECT_NAME"], "_source": "supgp"}
    kept, sats = [], []
    for r in latest.values():
        sats.append(_init_satrec(r))
        kept.append(r)
    return Catalog(kept, sats)


def load_snapshot(day_dir: str | Path, stamp: str, sets=GP_SETS,
                  supgp_starlink: bool = False) -> Catalog:
    """Load one archived snapshot, e.g. load_snapshot('snapshots/2026/12/26', '2007').

    supgp_starlink=True swaps Starlink's GP elements for SpaceX's own SupGP fit,
    which is made forward from their planned trajectory (manoeuvres included).
    """
    rows: list[dict] = []
    for name in sets:
        p = Path(day_dir) / f"{stamp}_{name}.csv.gz"
        if p.exists():
            rows.extend(read_omm_csv(p))
    if not rows:
        raise FileNotFoundError(f"no snapshot files for {stamp} in {day_dir}")
    override = None
    if supgp_starlink:
        p = Path(day_dir) / f"{stamp}_supgp-starlink.csv.gz"
        if not p.exists():
            raise FileNotFoundError(f"no SupGP Starlink file for {stamp} in {day_dir}")
        override = read_omm_csv(p)
    return build_catalog(rows, override)


# ---------------------------------------------------------------- orbit geometry

def perigee_apogee_km(cat: Catalog) -> tuple[np.ndarray, np.ndarray]:
    """Perigee and apogee altitude (km) from mean motion and eccentricity."""
    n = np.array([s.no_kozai for s in cat.sats]) / 60.0  # rad/min -> rad/s
    e = np.array([s.ecco for s in cat.sats])
    a = (MU_KM3_S2 / n**2) ** (1 / 3)
    return a * (1 - e) - EARTH_RADIUS_KM, a * (1 + e) - EARTH_RADIUS_KM


def leo_only(cat: Catalog, max_perigee_km: float = LEO_PERIGEE_MAX_KM) -> Catalog:
    perigee, _ = perigee_apogee_km(cat)
    keep = np.flatnonzero(perigee < max_perigee_km)
    return Catalog([cat.rows[i] for i in keep], [cat.sats[i] for i in keep])


# ---------------------------------------------------------------- propagation

def julian_dates(times: list[dt.datetime]) -> tuple[np.ndarray, np.ndarray]:
    """Split UTC datetimes into (whole-ish JD, fraction) as SGP4 expects."""
    jd, fr = [], []
    for t in times:
        t = t.astimezone(dt.timezone.utc)
        day = dt.datetime(t.year, t.month, t.day, tzinfo=dt.timezone.utc)
        jd0 = 2440587.5 + day.timestamp() / 86400.0  # JD of 0h UTC that day
        jd.append(jd0)
        fr.append((t - day).total_seconds() / 86400.0)
    return np.array(jd), np.array(fr)


def propagate(cat: Catalog, times: list[dt.datetime]):
    """Positions/velocities in TEME for every object at every time.

    Returns (err, r, v): err (n_sat, n_t) int (0 = ok), r and v (n_sat, n_t, 3)
    in km and km/s. Objects that fail (e.g. decayed) have err != 0 and NaN r/v.
    """
    jd, fr = julian_dates(times)
    err, r, v = SatrecArray(cat.sats).sgp4(jd, fr)
    bad = err != 0
    r[bad] = np.nan
    v[bad] = np.nan
    return err, r, v


def gmst_rad(jd: np.ndarray, fr: np.ndarray) -> np.ndarray:
    """Greenwich mean sidereal time (IAU-82), the angle used with TEME."""
    t = ((jd - 2451545.0) + fr) / 36525.0
    sec = (67310.54841 + (876600.0 * 3600 + 8640184.812866) * t
           + 0.093104 * t**2 - 6.2e-6 * t**3)
    return np.mod(np.deg2rad(sec / 240.0), 2 * np.pi)


def teme_to_ecef(r_teme: np.ndarray, times: list[dt.datetime]) -> np.ndarray:
    """Rotate TEME positions (..., n_t, 3) into Earth-fixed coordinates."""
    jd, fr = julian_dates(times)
    th = gmst_rad(jd, fr)
    c, s = np.cos(th), np.sin(th)
    x, y, z = r_teme[..., 0], r_teme[..., 1], r_teme[..., 2]
    return np.stack([c * x + s * y, -s * x + c * y, z], axis=-1)


def ecef_to_geodetic_spherical(r_ecef: np.ndarray):
    """Quick lat/lon/alt on a spherical Earth: good enough for display checks."""
    x, y, z = r_ecef[..., 0], r_ecef[..., 1], r_ecef[..., 2]
    rn = np.linalg.norm(r_ecef, axis=-1)
    lat = np.degrees(np.arcsin(z / rn))
    lon = np.degrees(np.arctan2(y, x))
    return lat, lon, rn - EARTH_RADIUS_KM


def _cli() -> None:
    """Sanity check on one archived snapshot: counts, LEO share, ISS position now."""
    import argparse

    ap = argparse.ArgumentParser()
    ap.add_argument("day_dir", help="e.g. ../orbit-watch-data/snapshots/2026/12/26")
    ap.add_argument("stamp", help="e.g. 2007")
    a = ap.parse_args()

    cat = load_snapshot(a.day_dir, a.stamp)
    leo = leo_only(cat)
    now = dt.datetime.now(dt.timezone.utc)
    err, r, _ = propagate(leo, [now])
    print(f"objects: {len(cat)}  LEO: {len(leo)}  failed to propagate now: {(err != 0).sum()}")

    ids = leo.norad_ids
    if 25544 in ids:
        i = int(np.flatnonzero(ids == 25544)[0])
        epoch = leo.rows[i]["EPOCH"]
        lat, lon, alt = ecef_to_geodetic_spherical(teme_to_ecef(r[i], [now]))
        print(f"ISS (epoch {epoch}): lat {lat[0]:.2f}  lon {lon[0]:.2f}  alt {alt[0]:.1f} km")
        print("Compare lat/lon with a live tracker such as celestrak.org or n2yo.com;")
        print("alt should be ~400-430 km. Differences of a few km are normal.")


if __name__ == "__main__":
    _cli()
