import json
from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from routing.client import Route, RoutingError
from weather.client import WeatherError

URL = "/api/plan"
BODY = {
    "origin": "32.78,-96.80",
    "destination": "39.74,-104.99",
    "departure": "2026-12-20T08:00:00-06:00",
    "load_lb": 35000,
}
ROUTE = {
    "id": "route-1",
    "distance_miles": 800.0,
    "duration_s": 43200.0,
    "checkpoints": [],
}


class PlanViewTests(SimpleTestCase):
    def post_json(self, body):
        return self.client.post(URL, data=json.dumps(body), content_type="application/json")

    def test_get_returns_405(self):
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 405)

    def test_invalid_json_returns_400(self):
        response = self.client.post(URL, data="{not json", content_type="application/json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("error", response.json())

    def test_missing_origin_returns_400(self):
        body = {key: value for key, value in BODY.items() if key != "origin"}
        response = self.post_json(body)
        self.assertEqual(response.status_code, 400)
        self.assertIn("error", response.json())

    @override_settings(ORS_API_KEY="")
    def test_missing_api_key_returns_500(self):
        response = self.post_json(BODY)
        self.assertEqual(response.status_code, 500)
        self.assertIn("error", response.json())

    @override_settings(ORS_API_KEY="test-key")
    @patch("plan.views.plan_routes", side_effect=RoutingError("upstream failed"))
    def test_routing_error_returns_502(self, _plan_routes):
        response = self.post_json(BODY)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json(), {"error": "upstream failed"})

    @override_settings(ORS_API_KEY="test-key")
    @patch("plan.services.weather_forecast", side_effect=WeatherError("weather unavailable"))
    @patch(
        "plan.services.ors_directions",
        return_value=Route(
            coords=((32.7767, -96.7970), (29.7604, -95.3698)),
            distance_m=400000.0,
            duration_s=7200.0,
        ),
    )
    def test_weather_error_returns_502(self, _directions, _forecast):
        response = self.post_json(BODY)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json(), {"error": "weather unavailable"})

    @override_settings(ORS_API_KEY="test-key")
    @patch("plan.views.plan_routes", return_value={"interval_miles": 25, "routes": [ROUTE]})
    def test_happy_path_returns_routes(self, _plan_routes):
        response = self.post_json(BODY)
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIsInstance(data["routes"], list)
        self.assertGreaterEqual(len(data["routes"]), 1)
        self.assertLessEqual(len(data["routes"]), 3)
        self.assertEqual(data["interval_miles"], 25)
