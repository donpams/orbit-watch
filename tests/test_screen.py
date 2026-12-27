"""Week 2 tests: the screener finds a known collision, and a coarse sweep misses nothing."""

import datetime as dt

import numpy as np
from sgp4.api import WGS72, Satrec

from orbit_watch.propagate import Catalog
from orbit_watch.screen import ScreenConfig, screen

MU, RE = 398600.8, 6378.135
EPOCH_DAYS = 27394.5   # SGP4 epoch: days since 1949-12-31 00:00 UTC
EPOCH = dt.datetime(1949, 12, 31, tzinfo=dt.timezone.utc) + dt.timedelta(days=EPOCH_DAYS)


def make_sat(alt_km, inc_deg, raan_deg, ma_deg, ecc=1e-4, argp_deg=0.0, bstar=1e-5):
    s = Satrec()
    n = np.sqrt(MU / (RE + alt_km) ** 3) * 60  # rad/min
    s.sgp4init(WGS72, "i", 0, EPOCH_DAYS, bstar, 0, 0, ecc, np.radians(argp_deg),
               np.radians(inc_deg), np.radians(ma_deg), n, np.radians(raan_deg))
    return s


def make_catalog(sats):
    rows = [{"NORAD_CAT_ID": str(90000 + k), "OBJECT_NAME": f"OBJ {k}",
             "EPOCH": EPOCH.isoformat()} for k in range(len(sats))]
    return Catalog(rows, sats)


def brute_force_closest(a, b, t_lo_min, t_hi_min, step_s=0.002):
    """Closest approach by sampling every step_s seconds: slow but obviously right."""
    ts = np.arange(t_lo_min * 60, t_hi_min * 60, step_s) / 60
    d = np.array([np.linalg.norm(np.subtract(a.sgp4_tsince(t)[1], b.sgp4_tsince(t)[1]))
                  for t in ts])
    k = int(np.argmin(d))
    return ts[k] * 60, d[k]


def crossing_pair():
    # Both orbits are set up to cross at the ascending node at the epoch. SGP4's
    # short-period terms shift each satellite by a few km, so the true miss is a
    # few km, not zero: brute force tells us the exact answer to check against.
    return make_sat(550, 53, 0, 0, ecc=0), make_sat(550, 97, 0, 0, ecc=0)


def test_matches_brute_force_on_a_crossing():
    a, b = crossing_pair()
    sats = [a, b, make_sat(800, 30, 180, 90)]  # plus a bystander far away
    start = EPOCH - dt.timedelta(minutes=10)
    df = screen(make_catalog(sats), start, ScreenConfig(threshold_km=5, step_s=30, days=0.05))
    assert len(df) == 1
    hit = df.iloc[0]
    assert {hit.norad_1, hit.norad_2} == {90000, 90001}

    t_true, miss_true = brute_force_closest(a, b, -1, 1)
    assert abs(hit.miss_km - miss_true) < 0.001                       # within 1 m
    assert abs((hit.tca_utc - EPOCH).total_seconds() - t_true) < 0.01  # within 10 ms
    # Two 7.59 km/s orbits crossing at 44 degrees: 2 * 7.59 * sin(22 deg) ~ 5.7 km/s
    assert 5.3 < hit.rel_speed_km_s < 6.1
    assert not hit.slow_pair
    # RIC components must add back up to the miss distance.
    assert np.isclose(np.hypot.reduce([hit.radial_km, hit.intrack_km, hit.crosstrack_km]),
                      hit.miss_km)


def test_threshold_is_respected():
    a, b = crossing_pair()   # true miss ~3.5 km
    cat = make_catalog([a, b])
    start = EPOCH - dt.timedelta(minutes=10)
    assert len(screen(cat, start, ScreenConfig(threshold_km=3, step_s=30, days=0.02))) == 0
    assert len(screen(cat, start, ScreenConfig(threshold_km=4, step_s=30, days=0.02))) == 1


def test_coarse_sweep_misses_nothing():
    """A 60 s sweep must find the same conjunctions as a near-exhaustive 5 s sweep."""
    rng = np.random.default_rng(1)
    sats = []
    for p in range(24):                     # a dense constellation shell
        for k in range(20):
            sats.append(make_sat(550 + rng.normal(0, 0.3), 53, 15 * p, 18 * k + rng.uniform(0, 3)))
    for _ in range(1500):                   # crossing traffic
        sats.append(make_sat(rng.uniform(530, 570), rng.uniform(0, 110), rng.uniform(0, 360),
                             rng.uniform(0, 360), ecc=rng.uniform(0, 0.003),
                             argp_deg=rng.uniform(0, 360)))
    cat = make_catalog(sats)
    start = EPOCH

    def found(step):
        df = screen(cat, start, ScreenConfig(threshold_km=10, step_s=step, days=0.1))
        return df

    fine, coarse = found(5), found(60)
    assert len(fine) > 5, "test catalog too sparse to be meaningful"

    key = lambda d: {(r.norad_1, r.norad_2, round(r.tca_utc.timestamp() / 10)) for r in d.itertuples()}
    missing = key(fine) - key(coarse)
    assert not missing, f"coarse sweep missed {len(missing)} of {len(fine)}"
    # Same encounters should come out with the same miss distance.
    m = fine.merge(coarse, on=["norad_1", "norad_2"], suffixes=("_f", "_c"))
    m = m[(m.tca_utc_f - m.tca_utc_c).abs() < dt.timedelta(seconds=10)]
    np.testing.assert_allclose(m.miss_km_f, m.miss_km_c, atol=1e-3)


def test_flags_pairs_flying_together():
    # Two satellites 1 km apart along the same orbit: a "launch train" pair.
    a = make_sat(550, 53, 0, 0, ecc=0)
    b = make_sat(550, 53, 0, np.degrees(1.0 / (RE + 550)), ecc=0)
    df = screen(make_catalog([a, b]), EPOCH, ScreenConfig(threshold_km=5, step_s=30, days=0.05))
    assert len(df) >= 1
    assert df.slow_pair.all()
