import time
import unittest

from engine.sampling import haversine_miles
from plan.corridor import MAX_POINTS, RADIUS_MILES, _layout, corridor_points


def _min_distance(point, vertices):
    return min(haversine_miles(point[0], point[1], lat, lon) for lat, lon in vertices)


def _brute_force(routes, max_points, radius_miles):
    sampled, lat_values, lon_values, _ = _layout(routes, max_points, radius_miles)
    return [
        (round(lat, 4), round(lon, 4))
        for lat in lat_values
        for lon in lon_values
        if min(haversine_miles(lat, lon, v_lat, v_lon) for v_lat, v_lon in sampled) <= radius_miles
    ]


class CorridorPointsTest(unittest.TestCase):
    def test_straight_route_points_within_radius(self):
        route = [(40.0, -100.0 + i * 0.05) for i in range(41)]
        points = corridor_points([route])
        self.assertTrue(points)
        for point in points:
            self.assertLessEqual(_min_distance(point, route), RADIUS_MILES + 1e-9)

    def test_far_point_excluded(self):
        route = [(40.0, -100.0), (40.0, -99.5)]
        points = corridor_points([route])
        self.assertTrue(points)
        for point in points:
            self.assertLessEqual(_min_distance(point, route), RADIUS_MILES + 1e-9)
        self.assertNotIn((41.0, -100.0), points)

    def test_one_mile_wide_line_points_within_radius_only(self):
        route = [(40.0, -100.0 + i * 0.01) for i in range(101)]
        points = corridor_points([route])
        self.assertTrue(points)
        for point in points:
            self.assertLessEqual(_min_distance(point, route), RADIUS_MILES + 1e-9)
        self.assertTrue(any(_min_distance(point, route) < 1.0 for point in points))
        outside = [p for p in points if abs(p[0] - 40.0) * 69.0 > RADIUS_MILES]
        self.assertEqual(outside, [])

    def test_long_route_respects_max_points(self):
        route = [(30.0 + i * 0.02, -110.0 + i * 0.02) for i in range(1001)]
        points = corridor_points([route])
        self.assertLessEqual(len(points), MAX_POINTS)
        self.assertTrue(points)

    def test_small_max_points_respected(self):
        route = [(30.0 + i * 0.02, -110.0 + i * 0.02) for i in range(1001)]
        points = corridor_points([route], max_points=50)
        self.assertLessEqual(len(points), 50)
        self.assertTrue(points)

    def test_spacing_is_uniform(self):
        route = [(40.0, -100.0 + i * 0.05) for i in range(101)]
        points = corridor_points([route])
        rows = {}
        for lat, lon in points:
            rows.setdefault(lat, []).append(lon)
        lon_diffs = []
        for lons in rows.values():
            lons.sort()
            lon_diffs.extend(round(b - a, 4) for a, b in zip(lons, lons[1:]))
        self.assertTrue(lon_diffs)
        self.assertLessEqual(max(lon_diffs) - min(lon_diffs), 2e-4)
        lats = sorted(rows)
        lat_diffs = [b - a for a, b in zip(lats, lats[1:])]
        self.assertLessEqual(max(lat_diffs) - min(lat_diffs), 2e-4)

    def test_bucketed_matches_brute_force(self):
        routes = [
            [(40.0, -100.0), (40.4, -99.2), (40.9, -98.6)],
            [(40.5, -100.5), (40.6, -100.4), (41.2, -99.9)],
        ]
        self.assertEqual(corridor_points(routes), _brute_force(routes, MAX_POINTS, RADIUS_MILES))

    def test_bucketed_matches_brute_force_at_small_cap(self):
        routes = [[(35.0, -105.0), (36.5, -103.0), (38.0, -101.0)]]
        self.assertEqual(
            corridor_points(routes, max_points=40),
            _brute_force(routes, 40, RADIUS_MILES),
        )

    def test_empty_input_returns_empty(self):
        self.assertEqual(corridor_points([]), [])
        self.assertEqual(corridor_points([[], []]), [])

    def test_sorted_and_unique(self):
        routes = [
            [(40.0, -100.0), (41.0, -99.0)],
            [(40.5, -100.5), (40.6, -100.4)],
        ]
        points = corridor_points(routes)
        self.assertEqual(points, sorted(points))
        self.assertEqual(len(points), len(set(points)))

    def test_large_route_completes_quickly(self):
        route = [(35.0 + i * 0.001, -105.0 + i * 0.001) for i in range(5000)]
        started = time.perf_counter()
        points = corridor_points([route])
        elapsed = time.perf_counter() - started
        self.assertLess(elapsed, 3.0)
        self.assertLessEqual(len(points), MAX_POINTS)


if __name__ == "__main__":
    unittest.main()
