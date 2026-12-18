import time
import unittest

from engine.sampling import haversine_miles
from plan.corridor import MAX_POINTS, RADIUS_MILES, corridor_points


def _min_distance(point, vertices):
    return min(haversine_miles(point[0], point[1], lat, lon) for lat, lon in vertices)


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

    def test_long_route_respects_max_points(self):
        route = [(30.0 + i * 0.02, -110.0 + i * 0.02) for i in range(1001)]
        points = corridor_points([route])
        self.assertLessEqual(len(points), MAX_POINTS)
        self.assertTrue(points)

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
