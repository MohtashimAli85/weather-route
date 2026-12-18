from unittest.mock import patch

from django.test import SimpleTestCase, override_settings

from routing.client import RoutingError
from routing.geocode import Place

URL = "/api/geocode"


@override_settings(ORS_API_KEY="test-key")
class GeocodeViewTests(SimpleTestCase):
    def test_missing_q_returns_400(self):
        response = self.client.get(URL)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"error": "q must be at least 3 characters"})

    def test_short_q_returns_400(self):
        response = self.client.get(URL, {"q": "ab"})
        self.assertEqual(response.status_code, 400)

    def test_post_returns_405(self):
        response = self.client.post(URL, {"q": "dallas"})
        self.assertEqual(response.status_code, 405)

    @override_settings(ORS_API_KEY="")
    def test_empty_key_returns_500(self):
        response = self.client.get(URL, {"q": "dallas"})
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json(), {"error": "ORS_API_KEY is not configured"})

    @patch("plan.geocode_views.search", side_effect=RoutingError("geocode request failed"))
    def test_routing_error_returns_502(self, search):
        response = self.client.get(URL, {"q": "dallas"})
        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json(), {"error": "geocode request failed"})

    @patch("plan.geocode_views.search")
    def test_success_returns_results(self, search):
        search.return_value = [Place(label="Dallas, TX, USA", lat=32.78, lon=-96.8)]
        response = self.client.get(URL, {"q": "  dallas  "})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"results": [{"label": "Dallas, TX, USA", "lat": 32.78, "lon": -96.8}]},
        )
        search.assert_called_once_with("dallas", api_key="test-key")
