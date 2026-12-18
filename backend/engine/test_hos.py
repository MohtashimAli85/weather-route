import pytest

from hos import BREAK_S, REST_S, Stop, elapsed_s, schedule

HOUR = 3600


def test_zero_drive_has_no_stops():
    assert schedule(0) == []


def test_seven_hours_has_no_stops():
    assert schedule(7 * HOUR) == []


def test_exactly_eight_hours_has_no_stops():
    assert schedule(8 * HOUR) == []


def test_nine_hours_has_one_break_at_eight_hours():
    assert schedule(9 * HOUR) == [Stop("break", 8 * HOUR, 8 * HOUR, BREAK_S)]


def test_exactly_eleven_hours_has_only_the_break():
    stops = schedule(11 * HOUR)
    assert stops == [Stop("break", 8 * HOUR, 8 * HOUR, BREAK_S)]


def test_16h11m_has_break_then_rest():
    total = 16 * HOUR + 11 * 60
    stops = schedule(total)
    assert stops == [
        Stop("break", 8 * HOUR, 8 * HOUR, BREAK_S),
        Stop("rest", 11 * HOUR, 11 * HOUR + BREAK_S, REST_S),
    ]
    assert elapsed_s(total, stops) == total + BREAK_S + REST_S


def test_30_hours_alternates_break_and_rest_before_arrival():
    stops = schedule(30 * HOUR)
    assert [(s.kind, s.drive_s) for s in stops] == [
        ("break", 8 * HOUR),
        ("rest", 11 * HOUR),
        ("break", 19 * HOUR),
        ("rest", 22 * HOUR),
    ]


def test_31_hours_adds_break_at_30h():
    stops = schedule(31 * HOUR)
    assert [(s.kind, s.drive_s) for s in stops] == [
        ("break", 8 * HOUR),
        ("rest", 11 * HOUR),
        ("break", 19 * HOUR),
        ("rest", 22 * HOUR),
        ("break", 30 * HOUR),
    ]


def test_30_hours_start_times_accumulate_durations():
    stops = schedule(31 * HOUR)
    starts = [s.start_s for s in stops]
    assert starts[0] == 8 * HOUR
    assert starts[1] == 11 * HOUR + BREAK_S
    assert starts[2] == 19 * HOUR + BREAK_S + REST_S
    assert starts[3] == 22 * HOUR + 2 * BREAK_S + REST_S
    assert starts[4] == 30 * HOUR + 2 * BREAK_S + 2 * REST_S


def test_elapsed_excludes_stop_at_its_own_drive_point():
    stops = schedule(9 * HOUR)
    assert elapsed_s(8 * HOUR, stops) == 8 * HOUR
    assert elapsed_s(8 * HOUR + 1, stops) == 8 * HOUR + 1 + BREAK_S


def test_elapsed_without_stops_is_identity():
    assert elapsed_s(12345.0, []) == 12345.0


@pytest.mark.parametrize("bad", [-1, -0.5, float("nan"), float("inf"), float("-inf")])
def test_schedule_rejects_invalid_drive(bad):
    with pytest.raises(ValueError):
        schedule(bad)
