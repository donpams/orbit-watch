"""Week 1 tests: SGP4 against the official verification case, OMM loading, frames."""

import datetime as dt

import numpy as np
import pytest
from sgp4.api import Satrec

from orbit_watch.propagate import (
    build_catalog, ecef_to_geodetic_spherical, leo_only, parse_omm_csv_text,
    perigee_apogee_km, propagate, teme_to_ecef,
)

# Satellite 00005 from Vallado et al. (2006), "Revisiting Spacetrack Report #3",
# file SGP4-VER.TLE. Expected TEME positions (km) from the published tcppver.out.
L1 = "1 00005U 58002B   00179.78495062  .00000023  00000-0  28098-4 0  4753"
L2 = "2 00005  34.2682 348.7242 1859667 331.7664  19.3264 10.82419157413667"
EXPECTED = {
    0.0: (7022.46529266, -1400.08296755, 0.03995155),
    360.0: (-7154.03120202, -3783.17682504, -3536.19412294),
}

# The same elements written as one OMM CSV row, the format CelesTrak serves.
OMM_CSV = (
    "OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,"
    "ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,"
    "ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT\n"
    "VANGUARD 1,1958-002B,2000-06-27T18:50:19.733568,10.82419157,.1859667,34.2682,"
    "348.7242,331.7664,19.3264,0,U,5,475,41366,.28098E-4,.23E-6,0\n"
)


@pytest.mark.parametrize("tsince", EXPECTED)
def test_sgp4_matches_vallado_verification(tsince):
    sat = Satrec.twoline2rv(L1, L2)
    err, r, _ = sat.sgp4_tsince(tsince)
    assert err == 0
    np.testing.assert_allclose(r, EXPECTED[tsince], atol=1e-6)


def test_omm_row_gives_same_orbit_as_tle():
    cat = build_catalog(parse_omm_csv_text(OMM_CSV))
    tle = Satrec.twoline2rv(L1, L2)
    for t in (0.0, 360.0, 1440.0):
        _, r_omm, _ = cat.sats[0].sgp4_tsince(t)
        _, r_tle, _ = tle.sgp4_tsince(t)
        np.testing.assert_allclose(r_omm, r_tle, atol=1e-3)  # 1 m


def test_duplicates_keep_latest_epoch():
    newer = OMM_CSV.splitlines()[1].replace("2000-06-27", "2000-06-28")
    cat = build_catalog(parse_omm_csv_text(OMM_CSV + newer + "\n"))
    assert len(cat) == 1
    assert cat.rows[0]["EPOCH"].startswith("2000-06-28")


def test_perigee_apogee_and_leo_filter():
    cat = build_catalog(parse_omm_csv_text(OMM_CSV))
    perigee, apogee = perigee_apogee_km(cat)
    # Vanguard 1: roughly 650 km x 3,800 km
    assert 600 < perigee[0] < 700
    assert 3700 < apogee[0] < 3900
    assert len(leo_only(cat)) == 1
    assert len(leo_only(cat, max_perigee_km=500)) == 0


def test_propagate_shapes_and_frame_rotation():
    cat = build_catalog(parse_omm_csv_text(OMM_CSV))
    times = [dt.datetime(2000, 6, 28, h, tzinfo=dt.timezone.utc) for h in (0, 6, 12)]
    err, r, v = propagate(cat, times)
    assert err.shape == (1, 3) and r.shape == (1, 3, 3) and v.shape == (1, 3, 3)
    assert (err == 0).all()
    ecef = teme_to_ecef(r, times)
    # A rotation about the z axis keeps the distance from Earth's centre and z.
    np.testing.assert_allclose(np.linalg.norm(ecef, axis=-1), np.linalg.norm(r, axis=-1))
    np.testing.assert_allclose(ecef[..., 2], r[..., 2])
    lat, lon, alt = ecef_to_geodetic_spherical(ecef)
    assert (np.abs(lat) <= 34.3).all()   # can't go past its inclination
    assert (alt > 600).all()


def test_tsince_matches_datetime_propagation():
    """propagate() with real datetimes must agree with minutes-since-epoch."""
    cat = build_catalog(parse_omm_csv_text(OMM_CSV))
    epoch = dt.datetime(2000, 6, 27, 18, 50, 19, 733568, tzinfo=dt.timezone.utc)
    _, r, _ = propagate(cat, [epoch + dt.timedelta(minutes=360)])
    np.testing.assert_allclose(r[0, 0], EXPECTED[360.0], atol=1e-3)
