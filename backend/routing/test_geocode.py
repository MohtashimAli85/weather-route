import io
import json
import unittest
import urllib.error
from unittest import mock

from routing.client import RoutingError
from routing.geocode import GEOCODE_URL, Place, search

KEY = "secret-key-123"


def ok_response(payload):
    body = json.dumps(payload).encode("utf-8")
    response = mock.MagicMock()
    response.read.return_value = body
    response.__enter__.return_value = response
    response.__exit__.return_value = False
    return response


FEATURES = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [-96.797, 32.7767]},
            "properties": {"label": "Dallas, TX, USA"},
        },
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [-95.3698, 29.7604]},
            "properties": {"label": "Houston, TX, USA"},
        },
    ],
}


class SearchTest(unittest.TestCase):
    def test_request_url_and_headers(self):
        with mock.patch("routing.geocode.urllib.request.urlopen", return_value=ok_response({"features": []})) as urlopen:
            search("Dallas TX", api_key=KEY, size=3)

        request = urlopen.call_args.args[0]
        self.assertEqual(urlopen.call_args.kwargs["timeout"], 20.0)
        self.assertTrue(request.full_url.startswith(GEOCODE_URL + "?"))
        self.assertIn("text=Dallas+TX", request.full_url)
        self.assertIn("boundary.country=US", request.full_url)
        self.assertIn("size=3", request.full_url)
        self.assertEqual(request.get_header("Authorization"), KEY)
        self.assertEqual(request.get_header("Accept"), "application/json, application/geo+json")

    def test_parses_places_as_lat_lon_in_order(self):
        with mock.patch("routing.geocode.urllib.request.urlopen", return_value=ok_response(FEATURES)):
            places = search("Texas", api_key=KEY)

        self.assertEqual(
            places,
            [
                Place(label="Dallas, TX, USA", lat=32.7767, lon=-96.797),
                Place(label="Houston, TX, USA", lat=29.7604, lon=-95.3698),
            ],
        )

    def test_empty_features_returns_empty_list(self):
        with mock.patch("routing.geocode.urllib.request.urlopen", return_value=ok_response({"features": []})):
            self.assertEqual(search("nowhere", api_key=KEY), [])

    def test_http_error_raises_routing_error_without_key(self):
        error = urllib.error.HTTPError(GEOCODE_URL, 403, "Forbidden", {}, io.BytesIO(b""))
        with mock.patch("routing.geocode.urllib.request.urlopen", side_effect=error):
            with self.assertRaises(RoutingError) as context:
                search("Dallas", api_key=KEY)

        self.assertIn("403", str(context.exception))
        self.assertNotIn(KEY, str(context.exception))

    def test_url_error_raises_routing_error(self):
        with mock.patch(
            "routing.geocode.urllib.request.urlopen",
            side_effect=urllib.error.URLError("no route to host"),
        ):
            with self.assertRaises(RoutingError):
                search("Dallas", api_key=KEY)

    def test_timeout_raises_routing_error(self):
        with mock.patch("routing.geocode.urllib.request.urlopen", side_effect=TimeoutError()):
            with self.assertRaises(RoutingError):
                search("Dallas", api_key=KEY)

    def test_invalid_json_raises_routing_error(self):
        response = ok_response({})
        response.read.return_value = b"not json"
        with mock.patch("routing.geocode.urllib.request.urlopen", return_value=response):
            with self.assertRaises(RoutingError):
                search("Dallas", api_key=KEY)

    def test_missing_keys_raise_routing_error(self):
        payload = {"features": [{"geometry": {"coordinates": [-96.8, 32.7]}}]}
        with mock.patch("routing.geocode.urllib.request.urlopen", return_value=ok_response(payload)):
            with self.assertRaises(RoutingError):
                search("Dallas", api_key=KEY)

    def test_blank_text_raises_value_error(self):
        with self.assertRaises(ValueError):
            search("   ", api_key=KEY)

    def test_empty_key_raises_value_error(self):
        with self.assertRaises(ValueError):
            search("Dallas", api_key="")

    def test_size_zero_raises_value_error(self):
        with self.assertRaises(ValueError):
            search("Dallas", api_key=KEY, size=0)


if __name__ == "__main__":
    unittest.main()
