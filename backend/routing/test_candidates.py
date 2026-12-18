import threading
import time
import types
import unittest

from engine.sampling import haversine_miles
from routing.candidates import (
    build_candidates,
    detour_waypoints,
    overlap_share,
    select_distinct,
)
from routing.client import Route, Step


def route(coords):
    return types.SimpleNamespace(coords=coords)


def plain_route(waypoints, preference):
    return Route(
        coords=tuple(waypoints),
        distance_m=float(len(waypoints)),
        duration_s=0.0,
        steps=tuple(
            Step(i, i + 1, 1.0, 1.0) for i in range(len(waypoints) - 1)
        ),
    )


def line(lat0, lon0, lat1, lon1, n=50):
    return [
        (lat0 + (lat1 - lat0) * i / (n - 1), lon0 + (lon1 - lon0) * i / (n - 1))
        for i in range(n)
    ]


class DetourWaypointsTest(unittest.TestCase):
    def setUp(self):
        self.origin = (32.78, -96.80)
        self.destination = (29.76, -95.37)
        self.mid = (
            (self.origin[0] + self.destination[0]) / 2,
            (self.origin[1] + self.destination[1]) / 2,
        )
        self.distance = haversine_miles(*self.origin, *self.destination)

    def test_left_and_right_are_symmetric_about_midpoint(self):
        left, right = detour_waypoints(self.origin, self.destination)
        self.assertAlmostEqual((left[0] + right[0]) / 2, self.mid[0], delta=0.001)
        self.assertAlmostEqual((left[1] + right[1]) / 2, self.mid[1], delta=0.001)

    def test_offset_is_ratio_of_distance(self):
        for ratio in (0.1, 0.2, 0.3):
            left, right = detour_waypoints(self.origin, self.destination, offset_ratio=ratio)
            expected = ratio * self.distance
            for point in (left, right):
                actual = haversine_miles(*point, *self.mid)
                self.assertAlmostEqual(actual / expected, 1.0, delta=0.02)


class BuildCandidatesTest(unittest.TestCase):
    def test_four_fetches_in_contract_order(self):
        origin = (32.78, -96.80)
        destination = (29.76, -95.37)
        calls = []
        lock = threading.Lock()

        def fake_fetch(waypoints, preference):
            with lock:
                calls.append((list(waypoints), preference))
            return plain_route(waypoints, preference)

        results = build_candidates(origin, destination, fake_fetch)

        self.assertEqual([r.distance_m for r in results], [2.0, 2.0, 3.0, 3.0])
        left, right = detour_waypoints(origin, destination)
        expected = [
            ([origin, destination], "fastest"),
            ([origin, destination], "shortest"),
            ([origin, left, destination], "fastest"),
            ([origin, right, destination], "fastest"),
        ]
        self.assertCountEqual(calls, expected)

    def test_fetches_run_concurrently(self):
        def slow_fetch(waypoints, preference):
            time.sleep(0.2)
            return plain_route(waypoints, preference)

        start = time.perf_counter()
        build_candidates((32.78, -96.80), (29.76, -95.37), slow_fetch)
        self.assertLess(time.perf_counter() - start, 0.5)

    def test_exceptions_propagate(self):
        def failing_fetch(waypoints, preference):
            raise RuntimeError("boom")

        with self.assertRaises(RuntimeError) as ctx:
            build_candidates((32.78, -96.80), (29.76, -95.37), failing_fetch)
        self.assertEqual(str(ctx.exception), "boom")

    def test_single_failure_propagates(self):
        def fetch(waypoints, preference):
            if len(waypoints) == 3 and preference == "fastest":
                raise ValueError("detour failed")
            return plain_route(waypoints, preference)

        with self.assertRaises(ValueError) as ctx:
            build_candidates((32.78, -96.80), (29.76, -95.37), fetch)
        self.assertEqual(str(ctx.exception), "detour failed")

    def test_detour_routes_are_trimmed_and_order_kept(self):
        origin = (32.78, -96.80)
        destination = (29.76, -95.37)

        def fetch(waypoints, preference):
            if len(waypoints) == 2:
                return plain_route(waypoints, preference)
            waypoint = waypoints[1]
            lat, lon = waypoint
            out = (lat + 0.05, lon)
            near = (lat + 0.001, lon + 0.001)
            coords = (waypoints[0], waypoint, out, near, waypoints[2])
            steps = (
                Step(0, 1, 1000.0, 100.0),
                Step(1, 3, 2000.0, 200.0),
                Step(3, 4, 500.0, 50.0),
            )
            return Route(coords=coords, distance_m=3500.0, duration_s=350.0, steps=steps)

        fastest, shortest, left_route, right_route = build_candidates(origin, destination, fetch)

        self.assertEqual(fastest.distance_m, 2.0)
        self.assertEqual(shortest.distance_m, 2.0)
        self.assertEqual(len(fastest.coords), 2)
        for detour in (left_route, right_route):
            self.assertEqual(len(detour.coords), 3)
            self.assertEqual(detour.distance_m, 1500.0)
            self.assertEqual(detour.duration_s, 150.0)
            self.assertEqual(detour.steps, (Step(0, 1, 1000.0, 100.0), Step(1, 2, 500.0, 50.0)))
        self.assertEqual(left_route.coords[1], detour_waypoints(origin, destination)[0])
        self.assertEqual(right_route.coords[1], detour_waypoints(origin, destination)[1])


class OverlapShareTest(unittest.TestCase):
    def test_identical_route_is_one(self):
        r = route(line(32.0, -96.0, 33.0, -95.0))
        self.assertEqual(overlap_share(r, route(list(r.coords))), 1.0)

    def test_far_route_is_zero(self):
        a = route(line(32.0, -96.0, 33.0, -95.0))
        b = route(line(45.0, -120.0, 46.0, -119.0))
        self.assertEqual(overlap_share(a, b), 0.0)

    def test_empty_is_zero(self):
        a = route(line(32.0, -96.0, 33.0, -95.0))
        self.assertEqual(overlap_share(route([]), a), 0.0)
        self.assertEqual(overlap_share(a, route([])), 0.0)

    def test_performance_two_2000_point_routes(self):
        a = route(line(32.0, -96.0, 40.0, -90.0, n=2000))
        b = route(line(32.0, -96.0, 40.0, -90.5, n=2000))
        start = time.perf_counter()
        overlap_share(a, b)
        self.assertLess(time.perf_counter() - start, 2.0)


class SelectDistinctTest(unittest.TestCase):
    def test_empty_input(self):
        self.assertEqual(select_distinct([]), [])

    def test_drops_exact_duplicate_and_keeps_order(self):
        a = route(line(32.0, -96.0, 33.0, -95.0))
        b = route(line(40.0, -100.0, 41.0, -99.0))
        a_copy = route(list(a.coords))
        result = select_distinct([a, a_copy, b])
        self.assertEqual(len(result), 2)
        self.assertIs(result[0], a)
        self.assertIs(result[1], b)

    def test_respects_limit(self):
        routes = [
            route(line(30.0 + i * 3, -100.0, 31.0 + i * 3, -99.0)) for i in range(6)
        ]
        result = select_distinct(routes, limit=3)
        self.assertEqual(len(result), 3)
        self.assertEqual([id(r) for r in result], [id(r) for r in routes[:3]])


if __name__ == "__main__":
    unittest.main()
