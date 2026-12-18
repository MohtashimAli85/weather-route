import json
import unittest
import urllib.error
from unittest.mock import patch

from routing.client import DIRECTIONS_URL, RoutingError, Route, Step, directions

API_KEY = "test-secret-key-123"
POINTS = [(52.52, 13.405), (52.5, 13.4), (52.48, 13.35)]
OK_BODY = {
    "features": [
        {
            "geometry": {"coordinates": [[13.405, 52.52], [13.4, 52.5], [13.35, 52.48]]},
            "properties": {"summary": {"distance": 4321.5, "duration": 612.25}},
        }
    ]
}
STEPS_BODY = {
    "features": [
        {
            "geometry": {"coordinates": [[13.405, 52.52], [13.4, 52.5], [13.35, 52.48]]},
            "properties": {
                "summary": {"distance": 4321.5, "duration": 612.25},
                "segments": [
                    {
                        "steps": [
                            {"distance": 1200.0, "duration": 100.0, "way_points": [0, 3]},
                            {"distance": 800.0, "duration": 60.0, "way_points": [3, 7]},
                        ]
                    }
                ],
            },
        }
    ]
}


class FakeResponse:
    def __init__(self, body):
        self._body = json.dumps(body).encode("utf-8")

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


class DirectionsTest(unittest.TestCase):
    def test_request_body_uses_lon_lat_order(self):
        with patch("routing.client.urllib.request.urlopen", return_value=FakeResponse(OK_BODY)) as urlopen:
            directions(POINTS, preference="fastest", api_key=API_KEY)
        request = urlopen.call_args[0][0]
        self.assertEqual(request.full_url, DIRECTIONS_URL)
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(
            json.loads(request.data),
            {
                "coordinates": [[13.405, 52.52], [13.4, 52.5], [13.35, 52.48]],
                "radiuses": [-1, -1, -1],
                "preference": "fastest",
                "units": "m",
            },
        )

    def test_authorization_header_is_set(self):
        with patch("routing.client.urllib.request.urlopen", return_value=FakeResponse(OK_BODY)) as urlopen:
            directions(POINTS, preference="shortest", api_key=API_KEY)
        request = urlopen.call_args[0][0]
        self.assertEqual(request.get_header("Authorization"), API_KEY)
        self.assertEqual(request.get_header("Content-type"), "application/json")

    def test_response_is_parsed_into_route(self):
        with patch("routing.client.urllib.request.urlopen", return_value=FakeResponse(OK_BODY)):
            route = directions(POINTS, preference="fastest", api_key=API_KEY)
        self.assertEqual(
            route,
            Route(
                coords=((52.52, 13.405), (52.5, 13.4), (52.48, 13.35)),
                distance_m=4321.5,
                duration_s=612.25,
            ),
        )

    def test_steps_are_parsed_from_segments(self):
        with patch("routing.client.urllib.request.urlopen", return_value=FakeResponse(STEPS_BODY)):
            route = directions(POINTS, preference="fastest", api_key=API_KEY)
        self.assertEqual(route.steps, (Step(0, 3, 1200.0, 100.0), Step(3, 7, 800.0, 60.0)))

    def test_missing_segments_gives_no_steps(self):
        with patch("routing.client.urllib.request.urlopen", return_value=FakeResponse(OK_BODY)):
            route = directions(POINTS, preference="fastest", api_key=API_KEY)
        self.assertEqual(route.steps, ())

    def test_http_error_raises_routing_error_without_key(self):
        error = urllib.error.HTTPError(DIRECTIONS_URL, 403, "Forbidden", None, None)
        with patch("routing.client.urllib.request.urlopen", side_effect=error):
            with self.assertRaises(RoutingError) as ctx:
                directions(POINTS, preference="fastest", api_key=API_KEY)
        self.assertIn("403", str(ctx.exception))
        self.assertNotIn(API_KEY, str(ctx.exception))

    def test_url_error_raises_routing_error(self):
        error = urllib.error.URLError("name resolution failed")
        with patch("routing.client.urllib.request.urlopen", side_effect=error):
            with self.assertRaises(RoutingError):
                directions(POINTS, preference="fastest", api_key=API_KEY)

    def test_invalid_preference_raises_value_error(self):
        with self.assertRaises(ValueError):
            directions(POINTS, preference="balanced", api_key=API_KEY)

    def test_one_point_raises_value_error(self):
        with self.assertRaises(ValueError):
            directions(POINTS[:1], preference="fastest", api_key=API_KEY)

    def test_empty_api_key_raises_value_error(self):
        with self.assertRaises(ValueError):
            directions(POINTS, preference="fastest", api_key="")


if __name__ == "__main__":
    unittest.main()
