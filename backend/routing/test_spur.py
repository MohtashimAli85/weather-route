import math
import unittest

from routing.client import Route, Step
from routing.spur import _find_spur_end, trim_spurs

MILES_PER_DEG = math.pi * 3958.8 / 180


def pt(x, y):
    return (y / MILES_PER_DEG, x / MILES_PER_DEG)


def make_route(points, steps):
    return Route(
        coords=tuple(pt(x, y) for x, y in points),
        distance_m=sum(step.distance_m for step in steps),
        duration_s=sum(step.duration_s for step in steps),
        steps=tuple(steps),
    )


MAIN_WITH_SPUR = [(0, 0), (1, 0), (1, 0.5), (1, 1.0), (1.0, 0.5), (1.05, 0.02), (2, 0), (3, 0)]
SPUR_STEPS = [
    Step(0, 1, 1000.0, 100.0),
    Step(1, 5, 2000.0, 200.0),
    Step(5, 6, 50.0, 10.0),
    Step(6, 7, 1000.0, 100.0),
]


class TrimSpursTest(unittest.TestCase):
    def test_no_spur_returns_same_object(self):
        route = make_route([(0, 0), (1, 0), (2, 0), (3, 0)], [Step(0, 1, 1000.0, 100.0), Step(1, 2, 1000.0, 100.0), Step(2, 3, 1000.0, 100.0)])
        self.assertIs(trim_spurs(route), route)

    def test_route_without_steps_returns_same_object(self):
        route = Route(coords=(pt(0, 0), pt(1, 0), pt(1, 0.05)), distance_m=0.0, duration_s=0.0)
        self.assertIs(trim_spurs(route), route)

    def test_one_spur_is_removed(self):
        route = make_route(MAIN_WITH_SPUR, SPUR_STEPS)
        result = trim_spurs(route)

        self.assertEqual(result.coords, tuple(pt(x, y) for x, y in [(0, 0), (1, 0), (2, 0), (3, 0)]))
        self.assertEqual(
            result.steps,
            (
                Step(0, 1, 1000.0, 100.0),
                Step(1, 2, 50.0, 10.0),
                Step(2, 3, 1000.0, 100.0),
            ),
        )
        self.assertAlmostEqual(result.distance_m, route.distance_m - 2000.0)
        self.assertAlmostEqual(result.duration_s, route.duration_s - 200.0)
        self.assertAlmostEqual(result.distance_m, 2050.0)
        self.assertAlmostEqual(result.duration_s, 210.0)

    def test_untouched_coords_and_steps_keep_values(self):
        route = make_route(MAIN_WITH_SPUR, SPUR_STEPS)
        result = trim_spurs(route)

        self.assertIs(result.coords[0], route.coords[0])
        self.assertIs(result.coords[1], route.coords[1])
        self.assertIs(result.coords[2], route.coords[6])
        self.assertIs(result.coords[3], route.coords[7])
        self.assertEqual(result.steps[0], route.steps[0])
        self.assertEqual(result.steps[1].distance_m, route.steps[2].distance_m)
        self.assertEqual(result.steps[2], Step(2, 3, route.steps[3].distance_m, route.steps[3].duration_s))

    def test_spur_ending_at_last_coord_is_removed(self):
        points = [(0, 0), (1, 0), (1, 0.5), (1, 1.0), (1.0, 0.5), (1.05, 0.02)]
        steps = [Step(0, 1, 1000.0, 100.0), Step(1, 5, 2000.0, 200.0)]
        result = trim_spurs(make_route(points, steps))

        self.assertEqual(result.coords, (pt(0, 0), pt(1, 0)))
        self.assertEqual(result.steps, (Step(0, 1, 1000.0, 100.0),))
        self.assertAlmostEqual(result.distance_m, 1000.0)
        self.assertAlmostEqual(result.duration_s, 100.0)

    def test_step_straddling_spur_edge_is_cut_in_half(self):
        steps = [
            Step(0, 3, 1000.0, 100.0),
            Step(3, 5, 2000.0, 200.0),
            Step(5, 6, 50.0, 10.0),
            Step(6, 7, 1000.0, 100.0),
        ]
        result = trim_spurs(make_route(MAIN_WITH_SPUR, steps))

        self.assertEqual(result.coords, tuple(pt(x, y) for x, y in [(0, 0), (1, 0), (2, 0), (3, 0)]))
        self.assertEqual(len(result.steps), 3)
        self.assertEqual(result.steps[0].start, 0)
        self.assertEqual(result.steps[0].end, 1)
        self.assertAlmostEqual(result.steps[0].distance_m, 500.0, places=6)
        self.assertAlmostEqual(result.steps[0].duration_s, 50.0, places=6)
        self.assertEqual(result.steps[1], Step(1, 2, 50.0, 10.0))
        self.assertEqual(result.steps[2], Step(2, 3, 1000.0, 100.0))
        self.assertAlmostEqual(result.distance_m, sum(step.distance_m for step in result.steps))
        self.assertAlmostEqual(result.duration_s, sum(step.duration_s for step in result.steps))
        self.assertAlmostEqual(result.distance_m, 1550.0, places=6)

    def test_straddling_step_around_nested_hook_leaves_no_spur(self):
        steps = [
            Step(0, 2, 1000.0, 100.0),
            Step(2, 4, 300.0, 30.0),
            Step(4, 5, 200.0, 20.0),
            Step(5, 6, 50.0, 10.0),
            Step(6, 7, 1000.0, 100.0),
        ]
        result = trim_spurs(make_route(MAIN_WITH_SPUR, steps))

        self.assertEqual(len(result.coords), 4)
        self.assertIs(trim_spurs(result), result)

    def test_long_section_returning_to_start_is_not_trimmed(self):
        out = [(x, 0) for x in range(16)]
        back = [(x, 0.5) for x in range(15, -1, -1)]
        points = out + back + [(0, 0.1)]
        steps = [
            Step(0, 15, 15000.0, 1500.0),
            Step(15, 31, 15000.0, 1500.0),
            Step(31, len(points) - 1, 100.0, 10.0),
        ]
        route = make_route(points, steps)
        self.assertIs(trim_spurs(route), route)

    def test_hook_exposed_only_after_later_removal_is_trimmed(self):
        points = [(0, 0), (1, 0), (1, 12.2), (1, 0.1), (0, 0.1), (2, 0.1), (3, 0.1)]
        steps = [Step(k, k + 1, 1000.0, 100.0) for k in range(len(points) - 1)]
        result = trim_spurs(make_route(points, steps))

        self.assertIs(trim_spurs(result), result)
        for i in range(len(result.coords)):
            self.assertIsNone(_find_spur_end(list(result.coords), i))


if __name__ == "__main__":
    unittest.main()
