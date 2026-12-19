import pytest

from ranking import (
    HIGH,
    LOW,
    MODERATE,
    NO_TRAVEL,
    SEVERE,
    RouteScore,
    _fmt_duration,
    ScoredCheckpoint,
    rank_routes,
    recommend,
    score_route,
)


def rs(route_id="r", severe=0.0, high=0.0, avg=0.0, duration=100.0, no_travel=False):
    return RouteScore(
        severe_miles=severe,
        high_miles=high,
        no_travel_miles=10.0 if no_travel else 0.0,
        avg_risk=avg,
        duration_s=duration,
        total_miles=10.0,
        no_travel=no_travel,
        route_id=route_id,
    )


def ids(routes):
    return [r.route_id for r in routes]


def cps(*pairs):
    return [ScoredCheckpoint(level=l, miles_covered=m) for l, m in pairs]


class TestScoreRoute:
    def test_miles_per_level(self):
        s = score_route("a", cps((LOW, 5), (HIGH, 2), (SEVERE, 3), (NO_TRAVEL, 1)), 600)
        assert s.severe_miles == 3
        assert s.high_miles == 2
        assert s.no_travel_miles == 1
        assert s.total_miles == 11
        assert s.duration_s == 600
        assert s.route_id == "a"

    def test_no_travel_flag_from_any_checkpoint(self):
        assert score_route("a", cps((NO_TRAVEL, 0), (LOW, 10)), 1).no_travel is True
        assert score_route("a", cps((SEVERE, 10)), 1).no_travel is False

    def test_avg_risk_is_mile_weighted(self):
        s = score_route("a", cps((LOW, 9), (SEVERE, 1)), 1)
        assert s.avg_risk == pytest.approx(0.3)

    def test_avg_risk_includes_no_travel_level(self):
        s = score_route("a", cps((MODERATE, 5), (NO_TRAVEL, 5)), 1)
        assert s.avg_risk == pytest.approx(2.5)

    def test_empty_checkpoints_raises(self):
        with pytest.raises(ValueError):
            score_route("a", [], 1)

    def test_zero_total_miles_raises(self):
        with pytest.raises(ValueError):
            score_route("a", cps((SEVERE, 0), (LOW, 0)), 1)

    def test_negative_miles_raises(self):
        with pytest.raises(ValueError):
            score_route("a", cps((LOW, 5), (SEVERE, -1)), 1)

    def test_invalid_level_raises(self):
        with pytest.raises(ValueError):
            score_route("a", cps((5, 1)), 1)


class TestRankTiebreaks:
    def test_severe_miles_decides_alone(self):
        ranked = rank_routes([rs("worse", severe=12.5), rs("better", severe=0.0)])
        assert ids(ranked) == ["better", "worse"]

    def test_high_miles_decides_when_severe_equal(self):
        ranked = rank_routes([rs("worse", high=4), rs("better", high=1)])
        assert ids(ranked) == ["better", "worse"]

    def test_avg_risk_decides_when_miles_equal(self):
        ranked = rank_routes([rs("worse", avg=2.0), rs("better", avg=1.2)])
        assert ids(ranked) == ["better", "worse"]

    def test_duration_decides_when_risk_equal(self):
        ranked = rank_routes([rs("slow", duration=900), rs("fast", duration=600)])
        assert ids(ranked) == ["fast", "slow"]

    def test_route_id_decides_when_everything_equal(self):
        ranked = rank_routes([rs("zeta"), rs("alpha")])
        assert ids(ranked) == ["alpha", "zeta"]

    def test_earlier_criterion_overrides_later(self):
        ranked = rank_routes([
            rs("low-severe-slow", severe=0, high=9, avg=3, duration=9000),
            rs("more-severe-fast", severe=1, high=0, avg=0, duration=1),
        ])
        assert ids(ranked) == ["low-severe-slow", "more-severe-fast"]

    def test_no_travel_route_loses_to_worse_travelable_route(self):
        ranked = rank_routes([
            rs("blocked", severe=0, high=0, avg=0, duration=1, no_travel=True),
            rs("risky", severe=50, high=50, avg=3, duration=9999),
        ])
        assert ids(ranked) == ["risky", "blocked"]

    def test_no_travel_routes_ordered_among_themselves(self):
        ranked = rank_routes([
            rs("b", severe=5, no_travel=True),
            rs("a", severe=1, no_travel=True),
        ])
        assert ids(ranked) == ["a", "b"]

    def test_rank_does_not_mutate_input(self):
        scores = [rs("b", severe=1), rs("a", severe=0)]
        rank_routes(scores)
        assert ids(scores) == ["b", "a"]


class TestFloatNoise:
    def test_tiny_severe_difference_is_ignored(self):
        ranked = rank_routes([
            rs("noisy-worse", severe=12.001, high=1),
            rs("clean", severe=12.0, high=0),
        ])
        assert ids(ranked) == ["clean", "noisy-worse"]

    def test_float_sum_noise_in_avg_is_ignored(self):
        ranked = rank_routes([
            rs("slow", avg=0.1 + 0.2, duration=900),
            rs("fast", avg=0.3, duration=600),
        ])
        assert ids(ranked) == ["fast", "slow"]

    def test_real_difference_at_two_decimals_counts(self):
        ranked = rank_routes([rs("b", severe=12.01), rs("a", severe=12.00)])
        assert ids(ranked) == ["a", "b"]


class TestRecommend:
    def test_empty_input(self):
        result = recommend([])
        assert result["best"] is None
        assert result["do_not_drive"] is False
        assert result["reason"] == "No routes to compare"

    def test_best_is_first_ranked(self):
        result = recommend([rs("worse", severe=12.5), rs("better", severe=0.0)])
        assert result["best"].route_id == "better"
        assert result["do_not_drive"] is False

    def test_reason_severe_miles(self):
        result = recommend([rs("worse", severe=12.5), rs("better", severe=0.0)])
        assert result["reason"] == "Fewer severe miles than worse (0.0 vs 12.5)"

    def test_reason_high_miles(self):
        result = recommend([rs("worse", high=4.25), rs("better", high=1)])
        assert result["reason"] == "Fewer high-risk miles than worse (1.0 vs 4.25)"

    def test_reason_avg_risk(self):
        result = recommend([rs("worse", avg=2.0), rs("better", avg=1.2)])
        assert result["reason"] == "Lower average risk than worse (1.20 vs 2.00)"

    def test_reason_avg_risk_zero_shows_two_decimals(self):
        result = recommend([rs("worse", avg=0.1), rs("better", avg=0.0)])
        assert result["reason"] == "Lower average risk than worse (0.00 vs 0.10)"

    def test_reason_duration(self):
        result = recommend([rs("slow", duration=900), rs("fast", duration=600)])
        assert result["reason"] == "Shorter travel time than slow (0h 10m vs 0h 15m)"

    def test_fmt_duration(self):
        assert _fmt_duration(58272.5) == "16h 11m"
        assert _fmt_duration(3600) == "1h 0m"
        assert _fmt_duration(3599) == "1h 0m"
        assert _fmt_duration(0) == "0h 0m"

    def test_reason_route_id_tie(self):
        result = recommend([rs("b"), rs("a")])
        assert result["best"].route_id == "a"
        assert result["reason"] == "Tied with b on every criterion; route ID breaks the tie"

    def test_reason_tie_uses_label(self):
        result = recommend([rs("b"), rs("a")], {"a": "Fastest", "b": "Shortest"})
        assert result["reason"] == "Tied with Shortest on every criterion; route ID breaks the tie"

    def test_reason_runner_up_no_travel(self):
        result = recommend([rs("blocked", no_travel=True), rs("risky", severe=40)])
        assert result["best"].route_id == "risky"
        assert result["reason"] == "Avoids the no-travel checkpoint blocked crosses"

    def test_reason_no_travel_uses_label(self):
        result = recommend(
            [rs("blocked", no_travel=True), rs("risky", severe=40)],
            {"blocked": "Fastest", "risky": "Alternate A"},
        )
        assert result["reason"] == "Avoids the no-travel checkpoint Fastest crosses"

    def test_reason_labels_used_in_every_phrase(self):
        labels = {"worse": "Fastest", "better": "Alternate A"}
        assert recommend([rs("worse", severe=1), rs("better")], labels)["reason"] == (
            "Fewer severe miles than Fastest (0.0 vs 1.0)"
        )
        assert recommend([rs("worse", high=1), rs("better")], labels)["reason"] == (
            "Fewer high-risk miles than Fastest (0.0 vs 1.0)"
        )
        assert recommend([rs("worse", avg=0.5), rs("better")], labels)["reason"] == (
            "Lower average risk than Fastest (0.00 vs 0.50)"
        )
        assert recommend([rs("worse", duration=900), rs("better", duration=600)], labels)["reason"] == (
            "Shorter travel time than Fastest (0h 10m vs 0h 15m)"
        )

    def test_missing_label_falls_back_to_route_id(self):
        result = recommend([rs("worse", severe=2), rs("better")], {"other": "Fastest"})
        assert result["reason"] == "Fewer severe miles than worse (0.0 vs 2.0)"

    def test_three_routes_reason_explains_each_win(self):
        fastest = rs("route-1", avg=0.10, duration=58272.5)
        alt_b = rs("route-2", avg=0.00, duration=65940)
        alt_a = rs("route-3", avg=0.00, duration=64980)
        result = recommend(
            [fastest, alt_b, alt_a],
            {"route-1": "Fastest", "route-2": "Alternate B", "route-3": "Alternate A"},
        )
        assert result["best"].route_id == "route-3"
        assert result["reason"] == (
            "Lower average risk than Fastest (0.00 vs 0.10) · "
            "Shorter travel time than Alternate B (18h 3m vs 18h 19m)"
        )

    def test_three_routes_reason_with_ids_when_no_labels(self):
        result = recommend([rs("c", avg=0.10), rs("b"), rs("a")])
        assert result["best"].route_id == "a"
        assert result["reason"] == (
            "Lower average risk than c (0.00 vs 0.10) · "
            "Tied with b on every criterion; route ID breaks the tie"
        )

    def test_reason_same_criterion_keeps_ranked_order(self):
        result = recommend([rs("c", severe=2), rs("b", severe=1), rs("a")])
        assert result["best"].route_id == "a"
        assert result["reason"] == (
            "Fewer severe miles than b (0.0 vs 1.0) · Fewer severe miles than c (0.0 vs 2.0)"
        )

    def test_reason_lower_ranked_criterion_sorts_before_higher_ranked(self):
        result = recommend([
            rs("second", avg=0.8),
            rs("third", severe=1, avg=0.1),
            rs("best", avg=0.5),
        ])
        assert result["best"].route_id == "best"
        assert result["reason"] == (
            "Fewer severe miles than third (0.0 vs 1.0) · "
            "Lower average risk than second (0.50 vs 0.80)"
        )

    def test_single_route_reason(self):
        result = recommend([rs("only", severe=2)])
        assert result["best"].route_id == "only"
        assert result["reason"] == "Only one route; nothing to compare against"

    def test_all_no_travel_sets_do_not_drive(self):
        result = recommend([
            rs("a", no_travel=True),
            rs("b", no_travel=True),
            rs("c", no_travel=True),
        ])
        assert result["do_not_drive"] is True
        assert result["reason"] == (
            "All 3 routes cross a no-travel checkpoint; delaying departure is recommended"
        )

    def test_single_no_travel_route_sets_do_not_drive(self):
        result = recommend([rs("only", no_travel=True)])
        assert result["do_not_drive"] is True
        assert result["reason"] == (
            "The only route crosses a no-travel checkpoint; delaying departure is recommended"
        )

    def test_one_travelable_route_clears_do_not_drive(self):
        result = recommend([rs("blocked", no_travel=True), rs("ok", severe=99)])
        assert result["do_not_drive"] is False
        assert result["best"].route_id == "ok"

    def test_end_to_end_from_checkpoints(self):
        clear = score_route("clear", cps((LOW, 20), (MODERATE, 5)), 1800)
        rough = score_route("rough", cps((SEVERE, 2), (LOW, 18)), 1500)
        result = recommend([rough, clear])
        assert result["best"].route_id == "clear"
        assert result["reason"] == "Fewer severe miles than rough (0.0 vs 2.0)"
