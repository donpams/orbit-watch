"""Find close approaches (conjunctions) between every pair of LEO objects.

How it works, cheapest step first:

1. Coarse sweep. Propagate everything every `step_s` seconds. At each step, a
   k-d tree finds pairs closer than a search radius R. R is big enough that no
   encounter can slip between two steps: two LEO objects close at most ~15.5
   km/s (head-on), so in half a step they cover at most 15.5 * step_s / 2 km.
2. Linear filter. For each pair found, assume straight-line relative motion
   around that step and compute when they'd be closest and how close. Keep the
   pair only if that predicted miss is under the threshold plus a safety margin
   (orbits curve, so straight lines are only approximately right).
3. Merge. One encounter can be caught by neighbouring steps; keep one per pair
   per pass.
4. Refine. For each survivor, find the true time of closest approach (TCA) and
   miss distance with full SGP4, using a bounded 1-D minimiser.

The output is positions-only: no uncertainty yet. Collision probability comes
in Week 6, once the error model (Week 5) says how wrong positions get.
"""

from __future__ import annotations

import datetime as dt
import time
from dataclasses import dataclass

import numpy as np
import pandas as pd
from scipy.optimize import minimize_scalar
from scipy.spatial import cKDTree
from sgp4.api import SatrecArray

from .propagate import Catalog, julian_dates

MAX_REL_SPEED_KM_S = 15.5   # head-on in LEO, with margin
CURVATURE_MARGIN_KM = 2.0   # slack for the straight-line approximation
SLOW_REL_SPEED_KM_S = 0.1   # below this, the pair is flying together (trains, docked, formations)


@dataclass
class ScreenConfig:
    threshold_km: float = 5.0
    step_s: float = 30.0
    days: float = 7.0
    chunk_steps: int = 120    # steps propagated at once (bounds memory)

    @property
    def search_radius_km(self) -> float:
        return self.threshold_km + MAX_REL_SPEED_KM_S * self.step_s / 2 + CURVATURE_MARGIN_KM


def _candidates(cat: Catalog, start: dt.datetime, cfg: ScreenConfig, verbose: bool):
    """Steps 1-2: coarse sweep + straight-line filter. Returns arrays i, j, t_guess (s from start)."""
    arr = SatrecArray(cat.sats)
    n_steps = int(np.ceil(cfg.days * 86400 / cfg.step_s)) + 1
    jd0, fr0 = julian_dates([start])
    R = cfg.search_radius_km
    half = cfg.step_s / 2
    keep_km = cfg.threshold_km + CURVATURE_MARGIN_KM
    out_i, out_j, out_t = [], [], []
    t_wall = time.time()

    for c0 in range(0, n_steps, cfg.chunk_steps):
        ks = np.arange(c0, min(c0 + cfg.chunk_steps, n_steps))
        secs = ks * cfg.step_s
        _, r, v = arr.sgp4(np.full(len(ks), jd0[0]), fr0[0] + secs / 86400.0)
        for col, t_s in enumerate(secs):
            rk, vk = r[:, col], v[:, col]
            ok = np.flatnonzero(np.isfinite(rk).all(axis=1))   # skip objects SGP4 gave up on
            pairs = cKDTree(rk[ok]).query_pairs(R, output_type="ndarray")
            if len(pairs) == 0:
                continue
            i, j = ok[pairs[:, 0]], ok[pairs[:, 1]]
            dr, dv = rk[j] - rk[i], vk[j] - vk[i]
            dv2 = np.einsum("ij,ij->i", dv, dv)
            tstar = np.where(dv2 > 0, -np.einsum("ij,ij->i", dr, dv) / np.maximum(dv2, 1e-12), 0.0)
            tstar = np.clip(tstar, -half, half)
            dmin = np.linalg.norm(dr + dv * tstar[:, None], axis=1)
            hit = dmin < keep_km
            out_i.append(i[hit]); out_j.append(j[hit]); out_t.append(t_s + tstar[hit])
        if verbose and (c0 // cfg.chunk_steps) % max(1, (n_steps // cfg.chunk_steps) // 10) == 0:
            done = ks[-1] + 1
            el = time.time() - t_wall
            print(f"  swept {done}/{n_steps} steps ({100*done/n_steps:.0f}%), "
                  f"{el:.0f}s elapsed, ~{el/done*(n_steps-done):.0f}s left", flush=True)

    if not out_i:
        return np.empty(0, int), np.empty(0, int), np.empty(0)
    return np.concatenate(out_i), np.concatenate(out_j), np.concatenate(out_t)


def _merge(i, j, t, gap_s: float):
    """Step 3: collapse hits of the same pair less than gap_s apart into one (median time)."""
    if len(i) == 0:
        return []
    order = np.lexsort((t, j, i))
    i, j, t = i[order], j[order], t[order]
    new = np.ones(len(i), bool)
    new[1:] = (i[1:] != i[:-1]) | (j[1:] != j[:-1]) | (np.diff(t) > gap_s)
    starts = np.flatnonzero(new)
    ends = np.append(starts[1:], len(i))
    return [(int(i[s]), int(j[s]), float(np.median(t[s:e])), float(t[s]), float(t[e - 1]))
            for s, e in zip(starts, ends)]


def _rel(cat: Catalog, a: int, b: int, jd0: float, fr0: float, t_s: float):
    fr = fr0 + t_s / 86400.0
    e1, r1, v1 = cat.sats[a].sgp4(jd0, fr)
    e2, r2, v2 = cat.sats[b].sgp4(jd0, fr)
    if e1 or e2:
        return None
    return np.array(r1), np.array(v1), np.array(r2), np.array(v2)


def _refine(cat: Catalog, a: int, b: int, t_lo: float, t_hi: float, jd0: float, fr0: float):
    """Step 4: true TCA and miss distance with SGP4 on [t_lo, t_hi]."""
    def dist(t_s):
        s = _rel(cat, a, b, jd0, fr0, t_s)
        return 1e9 if s is None else float(np.linalg.norm(s[2] - s[0]))
    res = minimize_scalar(dist, bounds=(t_lo, t_hi), method="bounded", options={"xatol": 1e-3})
    return res.x, res.fun


def _ric(r1, v1, r2):
    """Miss vector split into radial / in-track / cross-track of object 1 (km)."""
    rh = r1 / np.linalg.norm(r1)
    ch = np.cross(r1, v1); ch /= np.linalg.norm(ch)
    ih = np.cross(ch, rh)
    d = r2 - r1
    return float(d @ rh), float(d @ ih), float(d @ ch)


def screen(cat: Catalog, start: dt.datetime, cfg: ScreenConfig | None = None,
           verbose: bool = False) -> pd.DataFrame:
    """Every pair that comes within cfg.threshold_km during [start, start + cfg.days]."""
    cfg = cfg or ScreenConfig()
    t0 = time.time()
    i, j, t = _candidates(cat, start, cfg, verbose)
    groups = _merge(i, j, t, gap_s=3 * cfg.step_s)
    jd0, fr0 = (x[0] for x in julian_dates([start]))
    horizon = cfg.days * 86400

    rows = []
    for a, b, t_mid, t_first, t_last in groups:
        lo = max(0.0, t_first - cfg.step_s)
        hi = min(horizon, t_last + cfg.step_s)
        tca, miss = _refine(cat, a, b, lo, hi, jd0, fr0)
        if miss > cfg.threshold_km:
            continue
        r1, v1, r2, v2 = _rel(cat, a, b, jd0, fr0, tca)
        radial, intrack, cross = _ric(r1, v1, r2)
        ra, rb = cat.rows[a], cat.rows[b]
        rows.append({
            "tca_utc": start + dt.timedelta(seconds=tca),
            "miss_km": miss,
            "rel_speed_km_s": float(np.linalg.norm(v2 - v1)),
            "radial_km": radial, "intrack_km": intrack, "crosstrack_km": cross,
            "norad_1": int(ra["NORAD_CAT_ID"]), "name_1": ra["OBJECT_NAME"],
            "norad_2": int(rb["NORAD_CAT_ID"]), "name_2": rb["OBJECT_NAME"],
            "epoch_1": ra["EPOCH"], "epoch_2": rb["EPOCH"],
        })

    df = pd.DataFrame(rows)
    if len(df):
        # One row per pair per encounter: drop near-identical refinements of the same pass.
        df = (df.sort_values("miss_km")
                .assign(_t=lambda d: d.tca_utc.dt.floor("60s"))
                .drop_duplicates(["norad_1", "norad_2", "_t"]).drop(columns="_t")
                .sort_values("tca_utc").reset_index(drop=True))
        df["slow_pair"] = df.rel_speed_km_s < SLOW_REL_SPEED_KM_S
    if verbose:
        print(f"candidates {len(i)} -> merged {len(groups)} -> conjunctions {len(df)} "
              f"in {time.time() - t0:.0f}s")
    return df


def _cli() -> None:
    import argparse
    from pathlib import Path

    from .propagate import leo_only, load_snapshot

    ap = argparse.ArgumentParser(description="Screen an archived snapshot for close approaches.")
    ap.add_argument("day_dir", help="e.g. ../orbit-watch-data/snapshots/2026/12/26")
    ap.add_argument("stamp", help="e.g. 2007")
    ap.add_argument("--days", type=float, default=7.0)
    ap.add_argument("--threshold", type=float, default=5.0, help="km")
    ap.add_argument("--step", type=float, default=30.0, help="coarse step, seconds")
    ap.add_argument("--start", help="ISO UTC start; default = snapshot time")
    ap.add_argument("--supgp-starlink", action="store_true",
                    help="use SpaceX's SupGP elements for Starlink instead of GP")
    ap.add_argument("--out", help="CSV path; default data/screen_<date>_<stamp>[_supgp].csv")
    a = ap.parse_args()

    day = Path(a.day_dir)
    if a.start:
        start = dt.datetime.fromisoformat(a.start).replace(tzinfo=dt.timezone.utc)
    else:
        y, m, d = (int(p) for p in day.parts[-3:])
        start = dt.datetime(y, m, d, int(a.stamp[:2]), int(a.stamp[2:]), tzinfo=dt.timezone.utc)

    cat = leo_only(load_snapshot(day, a.stamp, supgp_starlink=a.supgp_starlink))
    cfg = ScreenConfig(threshold_km=a.threshold, step_s=a.step, days=a.days)
    print(f"{len(cat)} LEO objects, {a.days} days from {start:%Y-%m-%d %H:%M} UTC, "
          f"threshold {a.threshold} km, step {a.step} s (search radius {cfg.search_radius_km:.0f} km)")
    df = screen(cat, start, cfg, verbose=True)

    tag = "_supgp" if a.supgp_starlink else ""
    out = Path(a.out or f"data/screen_{start:%Y%m%d%H%M}_from_{a.stamp}{tag}.csv")
    out.parent.mkdir(parents=True, exist_ok=True)
    df.to_csv(out, index=False)

    fast = df[~df.slow_pair] if len(df) else df
    print(f"\nsaved {len(df)} conjunctions to {out}")
    if len(df):
        print(f"  {int(df.slow_pair.sum())} slow pairs (flying together: launch trains, docked, formations)")
        print(f"  {len(fast)} real crossings; closest 10:")
        cols = ["tca_utc", "miss_km", "rel_speed_km_s", "name_1", "name_2"]
        print(fast.nsmallest(10, "miss_km")[cols].to_string(index=False))


if __name__ == "__main__":
    _cli()
