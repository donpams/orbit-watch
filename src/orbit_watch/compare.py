"""Week 3: check our screen against CelesTrak's SOCRATES Plus, and track daily counts.

    # match our screen against a SOCRATES download
    python -m orbit_watch.compare socrates data/socrates/<file>.csv data/<our screen>.csv \\
        --snapshot ../orbit-watch-data/snapshots/2026/12/26 0551

    # conjunctions per day, split by Starlink involvement
    python -m orbit_watch.compare daily data/<our screen>.csv

SOCRATES Plus screens *active* satellites against the whole public catalog, and
skips pairs inside one operational constellation (the operator knows better).
To compare like with like we:
  * keep only SOCRATES events whose two objects are both in our LEO catalog,
  * drop same-constellation pairs from both sides (by name family, an
    approximation of SOCRATES's ops-status rule), and
  * drop pairs flying together (relative speed < 0.1 km/s: docked, trains).
"""

from __future__ import annotations

import argparse
import re
from pathlib import Path

import numpy as np
import pandas as pd

SLOW_KM_S = 0.1
FLEETS = ("STARLINK", "ONEWEB", "QIANFAN", "KUIPER", "HULIANWANG", "IRIDIUM", "GLOBALSTAR",
          "ORBCOMM", "FLOCK", "LEMUR", "SPACEBEE")


def fleet(name: str) -> str | None:
    n = str(name).upper()
    if " DEB" in n or "R/B" in n:
        return None                      # debris / rocket bodies never count as fleet members
    for f in FLEETS:
        if n.startswith(f):
            return f
    return None


def same_fleet(a: pd.Series, b: pd.Series) -> pd.Series:
    fa, fb = a.map(fleet), b.map(fleet)
    return fa.notna() & (fa == fb)


def pair_key(n1: pd.Series, n2: pd.Series) -> pd.Series:
    lo, hi = np.minimum(n1, n2), np.maximum(n1, n2)
    return lo.astype(str) + "-" + hi.astype(str)


def object_kind(name: str) -> str:
    n = str(name).upper()
    if " DEB" in n:
        return "debris"
    if "R/B" in n:
        return "rocket body"
    return "payload/other"


# ---------------------------------------------------------------- loading

def load_socrates(path: str | Path) -> pd.DataFrame:
    d = pd.read_csv(path)
    for k in ("1", "2"):
        d[f"status_{k}"] = d[f"name_{k}"].str.extract(r"\[(.*)\]\s*$", expand=False)
        d[f"name_{k}"] = d[f"name_{k}"].str.replace(r"\s*\[.*\]\s*$", "", regex=True)
    d["tca_utc"] = pd.to_datetime(d["tca_utc"], utc=True)
    d = d.rename(columns={"min_range_km": "miss_km"})
    d["key"] = pair_key(d.norad_1, d.norad_2)
    return d


def load_ours(path: str | Path) -> pd.DataFrame:
    d = pd.read_csv(path)
    d["tca_utc"] = pd.to_datetime(d["tca_utc"], utc=True, format="ISO8601")
    d["key"] = pair_key(d.norad_1, d.norad_2)
    return d


# ---------------------------------------------------------------- matching

def match(ours: pd.DataFrame, socr: pd.DataFrame, tol_s: float) -> pd.DataFrame:
    """For each SOCRATES event, the same pair in our screen with the nearest TCA within tol_s."""
    m = socr.reset_index().merge(ours[["key", "tca_utc", "miss_km", "rel_speed_km_s"]],
                                 on="key", how="left", suffixes=("_s", "_o"))
    m["dt_s"] = (m.tca_utc_o - m.tca_utc_s).dt.total_seconds()
    m = m[m.dt_s.abs().le(tol_s) | m.dt_s.isna()]
    m = m.sort_values("dt_s", key=lambda x: x.abs()).drop_duplicates("index")
    return socr.reset_index().merge(m[["index", "tca_utc_o", "miss_km_o", "dt_s"]],
                                    on="index", how="left").drop(columns="index")


def compare(ours: pd.DataFrame, socr: pd.DataFrame, catalog_ids: set[int],
            active_ids: set[int], tol_s: float = 120.0,
            window: tuple[pd.Timestamp, pd.Timestamp] | None = None):
    """catalog_ids: every object in our LEO catalog. active_ids: SOCRATES's primaries
    (CelesTrak's active set), since SOCRATES only reports events involving one."""
    cutoff = socr.miss_km.max()                      # the download only goes this far down the list
    # Only compare inside SOCRATES's computation interval (default: span of the file).
    w0, w1 = window or (socr.tca_utc.min(), socr.tca_utc.max())
    ours = ours[(ours.tca_utc >= w0) & (ours.tca_utc <= w1)]

    s = socr.copy()
    s["in_catalog"] = s.norad_1.isin(catalog_ids) & s.norad_2.isin(catalog_ids)
    s["excluded"] = same_fleet(s.name_1, s.name_2) | (s.rel_speed_km_s < SLOW_KM_S)
    comparable = s[s.in_catalog & ~s.excluded]
    missing_obj = s[~s.in_catalog & ~s.excluded]

    matched = match(ours, comparable, tol_s)
    found = matched[matched.miss_km_o.notna()]
    missed = matched[matched.miss_km_o.isna()]

    # The other direction: our events SOCRATES would have screened (one object
    # active, not same-fleet, not flying together) and that are clearly inside the
    # file's range (80% of its cutoff, to stay away from the list's edge).
    o = ours[(ours.norad_1.isin(active_ids) | ours.norad_2.isin(active_ids))
             & ~same_fleet(ours.name_1, ours.name_2)
             & (ours.rel_speed_km_s >= SLOW_KM_S) & (ours.miss_km < 0.8 * cutoff)]
    back = match(s, o, tol_s)
    ours_only = back[back.miss_km_o.isna()]

    lacking = pd.concat([missing_obj.loc[~missing_obj.norad_1.isin(catalog_ids), "name_1"],
                         missing_obj.loc[~missing_obj.norad_2.isin(catalog_ids), "name_2"]])
    return {"cutoff_km": cutoff, "socrates": s, "comparable": comparable,
            "missing_obj": missing_obj, "lacking_names": lacking,
            "found": found, "missed": missed, "ours_only": ours_only}


def report(r: dict) -> str:
    f, mi, c, mo = r["found"], r["missed"], r["comparable"], r["missing_obj"]
    lines = [
        f"SOCRATES events in file: {len(r['socrates'])} (closest first, down to {r['cutoff_km']:.3f} km)",
        f"  same-constellation or flying together (excluded): {int(r['socrates'].excluded.sum())}",
        f"  involve an object not in our LEO catalog:          {len(mo)}",
        f"  comparable (both objects in our catalog):          {len(c)}",
        "",
        f"Comparable events we also found: {len(f)}/{len(c)} ({100*len(f)/max(len(c),1):.1f}%)",
    ]
    if len(f):
        dm = (f.miss_km_o - f.miss_km).abs() * 1000
        lines += [
            f"  TCA difference  median {f.dt_s.abs().median():.2f} s, 95th pct {f.dt_s.abs().quantile(.95):.2f} s",
            f"  miss difference median {dm.median():.0f} m, 95th pct {dm.quantile(.95):.0f} m",
        ]
    lines += [f"Comparable events we missed: {len(mi)}",
              f"Our events under {0.8*r['cutoff_km']:.3f} km that SOCRATES should list but doesn't: "
              f"{len(r['ours_only'])}"]
    if len(r["lacking_names"]):
        lines += ["", "Objects we lack, behind the 'not in our catalog' events:"]
        lines += [f"  {k}: {v}" for k, v in r["lacking_names"].map(object_kind).value_counts().items()]
    return "\n".join(lines)


# ---------------------------------------------------------------- same-elements check

def replay(socr: pd.DataFrame, rows: list[dict], epoch_tol_s: float = 120.0) -> pd.DataFrame:
    """Recompute each SOCRATES event from the element sets SOCRATES itself used.

    Two screens with different element sets disagree even if both are correct.
    SOCRATES lists "days since epoch", so TCA minus that identifies the element
    set; `rows` is a pool of OMM rows from several snapshots to find it in.
    Returns one row per event: miss_replay_km, dt_s (NaN if elements not found).
    """
    from scipy.optimize import minimize_scalar

    from .propagate import _init_satrec, julian_dates

    pool: dict[int, dict[str, dict]] = {}
    for r in rows:
        pool.setdefault(int(r["NORAD_CAT_ID"]), {})[r["EPOCH"]] = r

    def find(norad, tca, days):
        want = tca - pd.Timedelta(days=days)
        best = min(pool.get(int(norad), {}).values(), default=None,
                   key=lambda r: abs(pd.Timestamp(r["EPOCH"], tz="UTC") - want))
        if best is None or abs((pd.Timestamp(best["EPOCH"], tz="UTC") - want).total_seconds()) > epoch_tol_s:
            return None
        return _init_satrec(best)

    miss, dt_s = [], []
    for e in socr.itertuples():
        a = find(e.norad_1, e.tca_utc, e.days_since_epoch_1)
        b = find(e.norad_2, e.tca_utc, e.days_since_epoch_2)
        if a is None or b is None:
            miss.append(np.nan); dt_s.append(np.nan)
            continue
        jd, fr = (x[0] for x in julian_dates([e.tca_utc.to_pydatetime()]))

        def dist(s):
            ra, rb = a.sgp4(jd, fr + s / 86400)[1], b.sgp4(jd, fr + s / 86400)[1]
            return float(np.linalg.norm(np.subtract(ra, rb)))
        q = minimize_scalar(dist, bounds=(-60, 60), method="bounded", options={"xatol": 1e-5})
        miss.append(q.fun); dt_s.append(q.x)
    return socr.assign(miss_replay_km=miss, dt_s=dt_s)


def replay_report(d: pd.DataFrame) -> str:
    ok = d[d.miss_replay_km.notna()]
    if not len(ok):
        return "no events had matching element sets in these snapshots"
    dm = (ok.miss_replay_km - ok.miss_km).abs() * 1000
    return (f"Events replayed with SOCRATES's own elements: {len(ok)}/{len(d)}\n"
            f"  miss difference: median {dm.median():.2f} m, 95th pct {dm.quantile(.95):.2f} m, max {dm.max():.1f} m\n"
            f"  TCA difference:  max {ok.dt_s.abs().max()*1000:.1f} ms")


def daily(df: pd.DataFrame, start: pd.Timestamp | None = None) -> pd.DataFrame:
    d = df[df.rel_speed_km_s >= SLOW_KM_S].copy()
    start = start or d.tca_utc.min().floor("min")
    d["day"] = ((d.tca_utc - start).dt.total_seconds() // 86400).astype(int) + 1
    s1, s2 = d.name_1.str.startswith("STARLINK"), d.name_2.str.startswith("STARLINK")
    d["kind"] = np.select([s1 & s2, s1 | s2], ["Starlink-Starlink", "Starlink-other"], "no Starlink")
    return pd.crosstab(d.day, d.kind, margins=True)


def _cli() -> None:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    a1 = sub.add_parser("socrates")
    a1.add_argument("socrates_csv")
    a1.add_argument("ours_csv")
    a1.add_argument("--snapshot", nargs=2, metavar=("DAY_DIR", "STAMP"), required=True,
                    help="the snapshot our screen used (to know which objects we have)")
    a1.add_argument("--tol", type=float, default=120.0, help="TCA match tolerance, seconds")
    a1.add_argument("--window", nargs=2, metavar=("START", "STOP"),
                    help="SOCRATES computation interval, UTC, e.g. 2026-12-26T13:00 2027-01-02T13:00")
    a3 = sub.add_parser("replay", help="recompute SOCRATES events from identical elements")
    a3.add_argument("socrates_csv")
    a3.add_argument("snapshots", nargs="+", help="DAY_DIR:STAMP, several around SOCRATES's run")
    a2 = sub.add_parser("daily")
    a2.add_argument("ours_csv")
    a = ap.parse_args()

    if a.cmd == "daily":
        print(daily(load_ours(a.ours_csv)))
        return

    if a.cmd == "replay":
        from .propagate import GP_SETS, read_omm_csv
        s = load_socrates(a.socrates_csv)
        s = s[~same_fleet(s.name_1, s.name_2) & (s.rel_speed_km_s >= SLOW_KM_S)]
        rows = []
        for item in a.snapshots:
            day, stamp = item.rsplit(":", 1)
            for name in GP_SETS:
                p = Path(day) / f"{stamp}_{name}.csv.gz"
                if p.exists():
                    rows.extend(read_omm_csv(p))
        print(replay_report(replay(s, rows)))
        return

    from .propagate import leo_only, load_snapshot
    day, stamp = a.snapshot
    ids = set(leo_only(load_snapshot(day, stamp)).norad_ids.tolist())
    active = set(load_snapshot(day, stamp, sets=("active",)).norad_ids.tolist())
    window = tuple(pd.Timestamp(t, tz="UTC") for t in a.window) if a.window else None
    r = compare(load_ours(a.ours_csv), load_socrates(a.socrates_csv), ids, active, a.tol, window)
    print(report(r))
    out = Path("data/compare")
    out.mkdir(parents=True, exist_ok=True)
    for k in ("found", "missed", "ours_only", "missing_obj"):
        r[k].to_csv(out / f"{k}.csv", index=False)
    print(f"\ndetails saved in {out}/ (found, missed, ours_only, missing_obj)")


if __name__ == "__main__":
    _cli()
