import math
from datetime import datetime, timedelta, timezone

import pytest

from hos import elapsed_s, schedule
from sampling import EARTH_RADIUS_MILES, haversine_miles, sample_checkpoints

UTC = timezone.utc
DEPART = datetime(2027, 1, 1, 8, 0, tzinfo=UTC)


def miles_to_deg(miles: float) -> float:
    return math.degrees(miles / EARTH_RADIUS_MILES)


def equator_route(length_miles: float) -> list[tuple[float, float]]:
    return [(0.0, 0.0), (0.0, miles_to_deg(length_miles))]


def test_haversine_la_to_nyc_within_one_percent():
    d = haversine_miles(34.0522, -118.2437, 40.7128, -74.0060)
    assert abs(d - 2445) / 2445 < 0.01


def test_haversine_same_point_is_zero():
    assert haversine_miles(10.0, 20.0, 10.0, 20.0) == pytest.approx(0.0, abs=1e-12)


def test_straight_100_miles_interval_25_gives_five_checkpoints():
    cps = sample_checkpoints(equator_route(100), 7200, DEPART, 25)
    assert [c.index for c in cps] == [0, 1, 2, 3, 4]
    assert [round(c.mile, 6) for c in cps] == [0, 25, 50, 75, 100]


def test_straight_route_positions_interpolate():
    cps = sample_checkpoints(equator_route(100), 7200, DEPART, 25)
    assert cps[0].lon == pytest.approx(0.0, abs=1e-9)
    assert cps[2].lon == pytest.approx(miles_to_deg(50), rel=1e-9)
    assert cps[4].lon == pytest.approx(miles_to_deg(100), rel=1e-9)
    assert all(c.lat == pytest.approx(0.0, abs=1e-12) for c in cps)


def test_miles_covered_sums_to_total():
    cps = sample_checkpoints(equator_route(100), 7200, DEPART, 25)
    assert [c.miles_covered for c in cps] == pytest.approx([12.5, 25, 25, 25, 12.5])
    assert sum(c.miles_covered for c in cps) == pytest.approx(100, abs=1e-9)


def test_miles_covered_sum_with_uneven_last_stretch():
    cps = sample_checkpoints(equator_route(70), 3600, DEPART, 50)
    assert [c.mile for c in cps] == pytest.approx([0, 50, 70])
    assert sum(c.miles_covered for c in cps) == pytest.approx(70, abs=1e-9)


def test_eta_is_linear_in_mile():
    cps = sample_checkpoints(equator_route(100), 7200, DEPART, 25)
    for c in cps:
        elapsed = (c.eta - DEPART).total_seconds()
        assert elapsed == pytest.approx(7200 * c.mile / 100, abs=1e-6)
    assert cps[0].eta == DEPART
    assert cps[-1].eta == DEPART + timedelta(seconds=7200)


def test_eta_is_utc_when_departure_has_other_offset():
    plus5 = timezone(timedelta(hours=5))
    cps = sample_checkpoints(equator_route(100), 7200, datetime(2027, 1, 1, 13, 0, tzinfo=plus5), 50)
    assert cps[0].eta.utcoffset() == timedelta(0)
    assert cps[0].eta == DEPART


def test_end_within_tolerance_of_last_sample_is_not_duplicated():
    cps = sample_checkpoints(equator_route(100.005), 7200, DEPART, 25)
    assert [round(c.mile, 3) for c in cps] == [0, 25, 50, 75, 100.005]
    assert len({c.mile for c in cps}) == len(cps)


def test_end_outside_tolerance_keeps_both_points():
    cps = sample_checkpoints(equator_route(100.5), 7200, DEPART, 25)
    assert [round(c.mile, 3) for c in cps] == [0, 25, 50, 75, 100, 100.5]


def test_multi_segment_route_l_shape():
    east = 30.0
    north = 40.0
    e = miles_to_deg(east)
    n = miles_to_deg(north)
    coords = [(0.0, 0.0), (0.0, e), (n, e)]
    cps = sample_checkpoints(coords, 7000, DEPART, 10)
    assert [round(c.mile, 6) for c in cps] == [0, 10, 20, 30, 40, 50, 60, 70]
    corner = cps[3]
    assert corner.lat == pytest.approx(0.0, abs=1e-9)
    assert corner.lon == pytest.approx(e, rel=1e-9)
    on_leg = cps[4]
    assert on_leg.lat == pytest.approx(n * 10 / 40, rel=1e-9)
    assert on_leg.lon == pytest.approx(e, rel=1e-9)
    assert cps[-1].lat == pytest.approx(n, rel=1e-9)
    assert sum(c.miles_covered for c in cps) == pytest.approx(70, abs=1e-9)


def test_multi_segment_eta_uses_total_length():
    coords = [(0.0, 0.0), (0.0, miles_to_deg(30)), (miles_to_deg(40), miles_to_deg(30))]
    cps = sample_checkpoints(coords, 7000, DEPART, 10)
    assert (cps[-1].eta - DEPART).total_seconds() == pytest.approx(7000)
    assert (cps[3].eta - DEPART).total_seconds() == pytest.approx(7000 * 30 / 70, abs=1e-6)


@pytest.mark.parametrize("interval", [5, 15, 0, -10, 100, 24.9])
def test_invalid_interval_raises(interval):
    with pytest.raises(ValueError):
        sample_checkpoints(equator_route(100), 7200, DEPART, interval)


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_valid_intervals_accepted(interval):
    cps = sample_checkpoints(equator_route(100), 7200, DEPART, interval)
    assert cps[0].mile == 0
    assert cps[-1].mile == pytest.approx(100)


@pytest.mark.parametrize("coords", [[], [(0.0, 0.0)]])
def test_fewer_than_two_coords_raises(coords):
    with pytest.raises(ValueError):
        sample_checkpoints(coords, 7200, DEPART, 25)


def test_zero_length_route_raises():
    with pytest.raises(ValueError):
        sample_checkpoints([(1.0, 1.0), (1.0, 1.0)], 7200, DEPART, 25)


def test_hos_stops_delay_eta_after_drive_points():
    duration = 24 * 3600
    coords = equator_route(1000)
    plain = {c.mile: c for c in sample_checkpoints(coords, duration, DEPART, 25)}
    stops = schedule(duration)
    with_stops = {
        c.mile: c for c in sample_checkpoints(
            coords, duration, DEPART, 25, time_offset=lambda drive: elapsed_s(drive, stops)
        )
    }
    assert with_stops[0.0].eta == DEPART
    assert (with_stops[400.0].eta - plain[400.0].eta).total_seconds() == pytest.approx(1800)
    assert (with_stops[600.0].eta - plain[600.0].eta).total_seconds() == pytest.approx(10.5 * 3600)


def test_naive_departure_raises():
    with pytest.raises(ValueError):
        sample_checkpoints(equator_route(100), 7200, datetime(2027, 1, 1, 8, 0), 25)
