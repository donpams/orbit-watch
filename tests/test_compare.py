"""Week 3 tests: SOCRATES parsing, matching rules, and the SupGP override."""

import io

import pandas as pd

from orbit_watch.compare import compare, daily, fleet, load_ours, load_socrates, replay
from orbit_watch.propagate import build_catalog, parse_omm_csv_text

# Same layout as the file converted from SOCRATES Plus's results table.
SOCRATES = """norad_1,name_1,days_since_epoch_1,tca_utc,min_range_km,rel_speed_km_s,norad_2,name_2,days_since_epoch_2,max_prob,dilution_threshold_km
26400,ISS (ZVEZDA) [+],0.869,2026-12-26 13:42:52.396,0.000,0.000,100057,SOYUZ-MS 29 [+],0.869,1.000E+00,0.000
44713,STARLINK-1007 [+],1.2,2026-12-27 01:00:00.000,0.050,10.1,25544,ISS (ZARYA) [+],0.5,1.0E-04,0.1
44714,STARLINK-1008 [+],1.2,2026-12-27 02:00:00.000,0.060,11.0,44715,STARLINK-1009 [+],1.0,1.0E-04,0.1
55045,CONTINUUM-1 [+],2.3,2026-12-28 12:25:03.708,0.100,14.3,99999,SOME R/B [-],2.9,2.7E-04,0.2
55045,CONTINUUM-1 [+],2.3,2026-12-28 13:00:00.000,0.200,14.3,25544,ISS (ZARYA) [+],2.9,2.7E-04,0.2
55045,CONTINUUM-1 [+],2.3,2026-12-28 14:00:00.000,0.300,14.3,44713,STARLINK-1007 [+],2.9,2.7E-04,0.2
"""

OURS = """tca_utc,miss_km,rel_speed_km_s,radial_km,intrack_km,crosstrack_km,norad_1,name_1,norad_2,name_2,epoch_1,epoch_2,slow_pair
2026-12-27 01:00:20+00:00,0.055,10.1,0,0,0,25544,ISS (ZARYA),44713,STARLINK-1007,x,x,False
2026-12-28 13:30:00+00:00,0.250,14.3,0,0,0,55045,CONTINUUM-1,25544,ISS (ZARYA),x,x,False
2026-12-29 09:00:00+00:00,0.050,12.0,0,0,0,25544,ISS (ZARYA),77777,FENGYUN 1C DEB,x,x,False
2026-12-29 10:00:00+00:00,0.050,12.0,0,0,0,88888,COSMOS 2251 DEB,77777,FENGYUN 1C DEB,x,x,False
"""


def run():
    socr = load_socrates(io.StringIO(SOCRATES))
    ours = load_ours(io.StringIO(OURS))
    catalog = {26400, 100057, 44713, 44714, 44715, 55045, 25544, 77777, 88888}
    active = {26400, 100057, 44713, 44714, 44715, 55045, 25544}
    window = (pd.Timestamp("2026-12-26 13:00", tz="UTC"), pd.Timestamp("2027-01-02 13:00", tz="UTC"))
    return compare(ours, socr, catalog, active, tol_s=120, window=window)


def test_parses_names_and_status():
    s = load_socrates(io.StringIO(SOCRATES))
    assert s.name_1[0] == "ISS (ZVEZDA)" and s.status_1[0] == "+"
    assert str(s.tca_utc.dt.tz) == "UTC"


def test_fleet_rule():
    assert fleet("STARLINK-1007") == "STARLINK"
    assert fleet("ISS (ZARYA)") is None
    assert fleet("IRIDIUM 33 DEB") is None   # debris is never a fleet member


def test_exclusions_and_catalog_gap():
    r = run()
    # docked ISS/Soyuz (slow) and Starlink-Starlink are excluded; the R/B is not in our catalog
    assert int(r["socrates"].excluded.sum()) == 2
    assert len(r["missing_obj"]) == 1
    assert list(r["lacking_names"].map(str)) == ["SOME R/B"]
    assert len(r["comparable"]) == 3


def test_matching_with_tolerance():
    r = run()
    # Starlink-ISS: ours is 20 s off -> found. CONTINUUM-ISS: ours is 30 min off -> missed.
    # CONTINUUM-Starlink: not in our screen at all -> missed.
    assert len(r["found"]) == 1
    assert abs(r["found"].dt_s.iloc[0] - 20) < 1e-6
    assert len(r["missed"]) == 2


def test_ours_only_needs_an_active_object():
    r = run()
    # ISS vs Fengyun debris: active involved, not in SOCRATES file -> ours only.
    # Debris vs debris: SOCRATES never screens that, so it must not count against them.
    assert len(r["ours_only"]) == 1
    assert r["ours_only"].iloc[0].key == "25544-77777"


def test_daily_counts():
    t = daily(load_ours(io.StringIO(OURS)))
    assert t.loc["All", "All"] == 4


# ---------------------------------------------------------------- SupGP override

GP = (
    "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,"
    "ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,"
    "ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT\n"
    "STARLINK-1007,2019-074A,2026-12-26T10:00:00.000000,15.06,.0001,53.05,100,90,270,0,U,44713,999,1000,.0001,.00001,0\n"
    "ISS (ZARYA),1998-067A,2026-12-26T10:00:00.000000,15.50,.0005,51.6,200,90,270,0,U,25544,999,1000,.0002,.00002,0\n"
)
# Operator data often leaves bookkeeping fields blank and may omit fractional seconds.
SUPGP = (
    "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,"
    "ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,"
    "ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT\n"
    "STARLINK-1007 (SUPGP),2019-074A,2026-12-26T08:00:00,15.07,.0001,53.05,100,90,271,0,U,44713,,,.0001,.00001,\n"
)


def test_supgp_overrides_gp_even_if_older():
    cat = build_catalog(parse_omm_csv_text(GP), override=parse_omm_csv_text(SUPGP))
    rows = {r["NORAD_CAT_ID"]: r for r in cat.rows}
    assert rows["44713"].get("_source") == "supgp"
    assert rows["44713"]["OBJECT_NAME"] == "STARLINK-1007"     # keeps the catalog name
    assert rows["44713"]["MEAN_MOTION"] == "15.07"
    assert rows["25544"].get("_source") is None                # others untouched
    assert len(cat) == 2


def test_catalog_numbers_above_the_sgp4_limit_load():
    # SpaceX's SupGP file carries temporary IDs far above what the sgp4 library accepts.
    cat = build_catalog(parse_omm_csv_text(GP.replace(",44713,", ",799500001,")))
    assert 799500001 in cat.norad_ids
    assert cat.sats[0].sgp4_tsince(0)[0] == 0


def test_replay_needs_matching_epochs():
    rows = parse_omm_csv_text(GP)
    tca = pd.Timestamp("2026-12-26T16:00", tz="UTC")
    ev = pd.DataFrame({"norad_1": [44713, 44713], "norad_2": [25544, 25544], "tca_utc": [tca, tca],
                       "days_since_epoch_1": [0.25, 0.75], "days_since_epoch_2": [0.25, 0.25],
                       "miss_km": [1.0, 1.0]})
    r = replay(ev, rows)
    assert r.miss_replay_km.notna().tolist() == [True, False]   # 2nd used an element set we lack
