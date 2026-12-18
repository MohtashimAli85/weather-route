import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from engine.sampling import haversine_miles
from plan import services
from plan.services import CANDIDATE_LABELS, METERS_PER_MILE, cached_directions, clear_cache, plan_routes
from plan.validation import PlanRequest
from routing.client import Route, RoutingError
from weather.client import Series

ORIGIN = (32.7767, -96.7970)
DESTINATION = (29.7604, -95.3698)
POINTS_PER_SEGMENT = 10


def _polyline(points):
    coords = []
    for (lat1, lon1), (lat2, lon2) in zip(points, points[1:]):
        for step in range(POINTS_PER_SEGMENT):
            f = step / POINTS_PER_SEGMENT
            coords.append((lat1 + f * (lat2 - lat1), lon1 + f * (lon2 - lon1)))
    coords.append(points[-1])
    return coords


def _route(points, duration_s=7200.0):
    coords = _polyline(points)
    miles = sum(
        haversine_miles(lat1, lon1, lat2, lon2)
        for (lat1, lon1), (lat2, lon2) in zip(coords, coords[1:])
    )
    return Route(coords=tuple(coords), distance_m=miles * METERS_PER_MILE, duration_s=duration_s)


def _straight_directions(points, *, preference, api_key, timeout=20.0):
    return _route([points[0], points[-1]])


def _detour_directions(points, *, preference, api_key, timeout=20.0):
    return _route(points)


def _failing_directions(points, *, preference, api_key, timeout=20.0):
    raise RoutingError("openrouteservice returned HTTP 500")


def _timed_directions(duration_s):
    def directions(points, *, preference, api_key, timeout=20.0):
        return _route([points[0], points[-1]], duration_s=duration_s)
    return directions


def _weather(wind=10.0, rain=0.0, snow=0.0):
    def fake_forecast(points, start, end):
        times = tuple(start.astimezone(timezone.utc) + timedelta(hours=h) for h in range(72))
        return [
            Series(times=times, wind_mph=(wind,) * 72, rain_in=(rain,) * 72, snow_in=(snow,) * 72)
            for _ in points
        ]
    return fake_forecast


fake_forecast = _weather()


def _request(interval_miles=25):
    return PlanRequest(
        origin=ORIGIN,
        destination=DESTINATION,
        departure=datetime.fromisoformat("2026-12-20T08:00:00-06:00"),
        load_lb=35000.0,
        interval_miles=interval_miles,
    )


class PlanRoutesTest(unittest.TestCase):
    def test_single_route_when_all_candidates_overlap(self):
        result = plan_routes(_request(), "key", directions=_straight_directions, forecast=fake_forecast)
        self.assertEqual(len(result["routes"]), 1)
        route = result["routes"][0]
        self.assertEqual(route["id"], "route-1")
        self.assertEqual(route["checkpoints"][0]["mile"], 0.0)

    def test_every_route_has_a_candidate_label(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=fake_forecast)
        for route in result["routes"]:
            self.assertIn(route["label"], CANDIDATE_LABELS)

    def test_first_route_is_labelled_fastest(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=fake_forecast)
        self.assertEqual(result["routes"][0]["label"], "Fastest")

    def test_recommendation_label_matches_recommended_route(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=fake_forecast)
        recommended = next(r for r in result["routes"] if r["id"] == result["recommendation"]["route_id"])
        self.assertEqual(result["recommendation"]["label"], recommended["label"])

    def test_checkpoint_keys_and_last_mile_matches_distance(self):
        result = plan_routes(_request(), "key", directions=_straight_directions, forecast=fake_forecast)
        route = result["routes"][0]
        expected_keys = {"index", "lat", "lon", "mile", "eta", "miles_covered", "weather", "levels", "level"}
        for checkpoint in route["checkpoints"]:
            self.assertEqual(set(checkpoint), expected_keys)
        last = route["checkpoints"][-1]
        self.assertAlmostEqual(last["mile"], route["distance_miles"], delta=0.05)

    def test_interval_miles_is_echoed(self):
        result = plan_routes(_request(interval_miles=50), "key", directions=_straight_directions, forecast=fake_forecast)
        self.assertEqual(result["interval_miles"], 50)

    def test_multiple_routes_kept_when_candidates_differ(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=fake_forecast)
        self.assertGreater(len(result["routes"]), 1)
        self.assertEqual(
            [route["id"] for route in result["routes"]],
            [f"route-{i}" for i in range(1, len(result["routes"]) + 1)],
        )

    def test_routes_never_exceed_three(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=fake_forecast)
        self.assertLessEqual(len(result["routes"]), 3)

    def test_routing_error_propagates(self):
        with self.assertRaises(RoutingError):
            plan_routes(_request(), "key", directions=_failing_directions, forecast=fake_forecast)

    def test_severe_wind_blocks_every_route(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=_weather(wind=60.0))
        self.assertTrue(result["recommendation"]["do_not_drive"])
        for route in result["routes"]:
            self.assertTrue(route["score"]["no_travel"])

    def test_calm_weather_recommends_first_route(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=fake_forecast)
        self.assertFalse(result["recommendation"]["do_not_drive"])
        self.assertEqual(result["recommendation"]["route_id"], result["routes"][0]["id"])

    def test_checkpoints_carry_weather_and_levels(self):
        result = plan_routes(_request(), "key", directions=_straight_directions, forecast=fake_forecast)
        for checkpoint in result["routes"][0]["checkpoints"]:
            self.assertIn("weather", checkpoint)
            self.assertIn("levels", checkpoint)
            self.assertIn("level", checkpoint)

    def test_series_values_drive_checkpoint_level(self):
        result = plan_routes(_request(), "key", directions=_straight_directions, forecast=_weather(wind=30.0))
        for checkpoint in result["routes"][0]["checkpoints"]:
            self.assertEqual(checkpoint["weather"]["wind_mph"], 30.0)
            self.assertEqual(checkpoint["levels"]["wind"], "moderate")
            self.assertEqual(checkpoint["level"], "moderate")


class HoursOfServiceTest(unittest.TestCase):
    def test_long_route_gets_break_then_rest_with_arrival_after_stops(self):
        result = plan_routes(_request(), "key", directions=_timed_directions(58260.0), forecast=fake_forecast)
        route = result["routes"][0]
        self.assertEqual(route["duration_s"], 58260.0)
        self.assertEqual(route["elapsed_s"], 96060.0)
        self.assertEqual(
            [stop["kind"] for stop in route["stops"]],
            ["break", "rest"],
        )
        departure_utc = datetime(2026, 12, 20, 14, 0, tzinfo=timezone.utc)
        self.assertEqual(
            route["stops"][0]["start"],
            (departure_utc + timedelta(hours=8)).isoformat(),
        )
        self.assertEqual(
            route["stops"][0]["end"],
            (departure_utc + timedelta(hours=8, minutes=30)).isoformat(),
        )
        self.assertEqual(
            route["stops"][1]["start"],
            (departure_utc + timedelta(seconds=41400)).isoformat(),
        )
        self.assertEqual(
            route["stops"][1]["end"],
            (departure_utc + timedelta(seconds=77400)).isoformat(),
        )
        self.assertEqual(
            route["arrival"],
            (departure_utc + timedelta(seconds=58260 + 37800)).isoformat(),
        )

    def test_stop_mile_follows_drive_fraction(self):
        result = plan_routes(_request(), "key", directions=_timed_directions(58260.0), forecast=fake_forecast)
        route = result["routes"][0]
        self.assertAlmostEqual(route["stops"][0]["mile"], route["distance_miles"] * 28800 / 58260, delta=0.05)
        self.assertAlmostEqual(route["stops"][1]["mile"], route["distance_miles"] * 39600 / 58260, delta=0.05)

    def test_short_route_has_no_stops_and_arrival_is_duration(self):
        result = plan_routes(_request(), "key", directions=_timed_directions(7200.0), forecast=fake_forecast)
        route = result["routes"][0]
        self.assertEqual(route["stops"], [])
        self.assertEqual(route["elapsed_s"], 7200.0)
        departure_utc = datetime(2026, 12, 20, 14, 0, tzinfo=timezone.utc)
        self.assertEqual(route["arrival"], (departure_utc + timedelta(seconds=7200)).isoformat())

    def test_checkpoint_beyond_eleven_hours_is_delayed_by_stops(self):
        result = plan_routes(_request(), "key", directions=_timed_directions(58260.0), forecast=fake_forecast)
        route = result["routes"][0]
        departure_utc = datetime(2026, 12, 20, 14, 0, tzinfo=timezone.utc)
        last = datetime.fromisoformat(route["checkpoints"][-1]["eta"])
        without_stops = departure_utc + timedelta(seconds=58260)
        self.assertEqual(last - without_stops, timedelta(hours=10, minutes=30))

    def test_checkpoint_before_first_break_is_unaffected(self):
        result = plan_routes(_request(), "key", directions=_timed_directions(58260.0), forecast=fake_forecast)
        departure_utc = datetime(2026, 12, 20, 14, 0, tzinfo=timezone.utc)
        first = datetime.fromisoformat(result["routes"][0]["checkpoints"][1]["eta"])
        self.assertLess(first, departure_utc + timedelta(hours=8))


class GeometryTest(unittest.TestCase):
    def test_every_route_has_geometry_starting_at_origin_lon_lat(self):
        result = plan_routes(_request(), "key", directions=_detour_directions, forecast=fake_forecast)
        for route in result["routes"]:
            self.assertEqual(route["geometry"][0], [ORIGIN[1], ORIGIN[0]])

    def test_typical_route_is_sent_unthinned(self):
        coords = [(32.0 + i * 0.0001, -96.0 + i * 0.0001) for i in range(5000)]
        geometry = services._geometry(coords)
        self.assertEqual(len(geometry), 5000)

    def test_route_over_limit_is_thinned_keeping_endpoints(self):
        coords = [(32.0 + i * 0.0001, -96.0 + i * 0.0001) for i in range(9000)]
        geometry = services._geometry(coords)
        self.assertEqual(len(geometry), services.MAX_GEOMETRY_POINTS)
        self.assertEqual(services.MAX_GEOMETRY_POINTS, 8000)
        self.assertEqual(geometry[0], [round(coords[0][1], 5), round(coords[0][0], 5)])
        self.assertEqual(geometry[-1], [round(coords[-1][1], 5), round(coords[-1][0], 5)])

    def test_short_route_keeps_all_points(self):
        coords = [(32.0 + i * 0.01, -96.0) for i in range(10)]
        geometry = services._geometry(coords)
        self.assertEqual(geometry, [[-96.0, round(lat, 5)] for lat, _ in coords])


class HeatmapTest(unittest.TestCase):
    def _plan(self, departure=None, forecast=fake_forecast):
        request = _request()
        if departure is not None:
            request = PlanRequest(
                origin=request.origin,
                destination=request.destination,
                departure=departure,
                load_lb=request.load_lb,
                interval_miles=request.interval_miles,
            )
        return plan_routes(request, "key", directions=_detour_directions, forecast=forecast)

    def test_heatmap_hours_and_start(self):
        result = self._plan()
        self.assertEqual(result["heatmap"]["hours"], 48)
        self.assertGreater(len(result["heatmap"]["start"]), 0)

    def test_heatmap_points_have_48_hour_lists(self):
        points = self._plan()["heatmap"]["points"]
        self.assertGreater(len(points), 0)
        for point in points:
            for key in ("levels", "wind", "rain", "snow"):
                self.assertEqual(len(point[key]), 48)

    def test_calm_weather_is_level_zero(self):
        points = self._plan()["heatmap"]["points"]
        for point in points:
            self.assertEqual(set(point["levels"]), {0})

    def test_severe_wind_is_level_four_on_grid(self):
        points = self._plan(forecast=_weather(wind=60.0))["heatmap"]["points"]
        self.assertGreater(len(points), 0)
        for point in points:
            self.assertEqual(set(point["levels"]), {4})

    def test_start_on_the_hour_equals_departure(self):
        departure = datetime(2026, 12, 20, 14, 0, tzinfo=timezone.utc)
        result = self._plan(departure=departure)
        self.assertEqual(result["heatmap"]["start"], departure.isoformat())

    def test_start_rounds_up_to_next_hour(self):
        departure = datetime(2026, 12, 20, 8, 30, tzinfo=timezone.utc)
        result = self._plan(departure=departure)
        self.assertEqual(
            result["heatmap"]["start"],
            datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc).isoformat(),
        )


class CachedDirectionsTest(unittest.TestCase):
    def setUp(self):
        clear_cache()

    def test_same_points_and_preference_fetch_once(self):
        points = [ORIGIN, DESTINATION]
        with mock.patch("plan.services.ors_directions", side_effect=_straight_directions) as fake:
            first = cached_directions(points, preference="fastest", api_key="key")
            second = cached_directions(points, preference="fastest", api_key="key")
        self.assertEqual(fake.call_count, 1)
        self.assertIs(first, second)

    def test_different_preference_fetches_again(self):
        points = [ORIGIN, DESTINATION]
        with mock.patch("plan.services.ors_directions", side_effect=_straight_directions) as fake:
            cached_directions(points, preference="fastest", api_key="key")
            cached_directions(points, preference="shortest", api_key="key")
        self.assertEqual(fake.call_count, 2)

    def test_points_within_four_decimals_share_entry(self):
        near = [(ORIGIN[0] + 0.00001, ORIGIN[1]), DESTINATION]
        with mock.patch("plan.services.ors_directions", side_effect=_straight_directions) as fake:
            cached_directions([ORIGIN, DESTINATION], preference="fastest", api_key="key")
            cached_directions(near, preference="fastest", api_key="key")
        self.assertEqual(fake.call_count, 1)

    def test_failures_are_not_cached(self):
        points = [ORIGIN, DESTINATION]
        with mock.patch("plan.services.ors_directions", side_effect=RoutingError("boom")) as fake:
            with self.assertRaises(RoutingError):
                cached_directions(points, preference="fastest", api_key="key")
            with self.assertRaises(RoutingError):
                cached_directions(points, preference="fastest", api_key="key")
        self.assertEqual(fake.call_count, 2)

    def test_entry_refetched_after_ttl(self):
        points = [ORIGIN, DESTINATION]
        with mock.patch("plan.services.ors_directions", side_effect=_straight_directions) as fake:
            with mock.patch("plan.services.time.monotonic", return_value=1000.0):
                cached_directions(points, preference="fastest", api_key="key")
            with mock.patch("plan.services.time.monotonic", return_value=1000.0 + 3601):
                cached_directions(points, preference="fastest", api_key="key")
        self.assertEqual(fake.call_count, 2)

    def test_oldest_entry_evicted_over_max(self):
        with mock.patch("plan.services.ors_directions", side_effect=_straight_directions) as fake:
            for i in range(services.CACHE_MAX_ENTRIES + 1):
                cached_directions([(10.0 + i * 0.001, 20.0), DESTINATION], preference="fastest", api_key="key")
            cached_directions([(10.0, 20.0), DESTINATION], preference="fastest", api_key="key")
        self.assertEqual(fake.call_count, services.CACHE_MAX_ENTRIES + 2)


if __name__ == "__main__":
    unittest.main()
