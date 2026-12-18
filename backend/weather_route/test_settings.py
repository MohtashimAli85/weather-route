from django.test import SimpleTestCase, override_settings

from weather_route.env import clean_secret, parse_origins

ORIGIN = "https://web.example.com"
PREFLIGHT_HEADERS = {
    "HTTP_ORIGIN": ORIGIN,
    "HTTP_ACCESS_CONTROL_REQUEST_METHOD": "POST",
    "HTTP_ACCESS_CONTROL_REQUEST_HEADERS": "content-type",
}


class CleanSecretTests(SimpleTestCase):
    def test_strips_whitespace_and_newlines(self):
        self.assertEqual(clean_secret("  key-123 \n"), "key-123")

    def test_strips_double_quotes(self):
        self.assertEqual(clean_secret('"key-123"'), "key-123")

    def test_strips_single_quotes(self):
        self.assertEqual(clean_secret("'key-123'"), "key-123")

    def test_strips_quotes_with_surrounding_spaces(self):
        self.assertEqual(clean_secret('  "key-123"  '), "key-123")

    def test_empty_and_none_return_empty(self):
        self.assertEqual(clean_secret(""), "")
        self.assertEqual(clean_secret(None), "")

    def test_internal_quote_is_left_alone(self):
        self.assertEqual(clean_secret('ab"cd'), 'ab"cd')


class ParseOriginsTests(SimpleTestCase):
    def test_splits_strips_and_drops_empties(self):
        self.assertEqual(parse_origins("a, b ,,c"), ["a", "b", "c"])

    def test_empty_returns_empty_list(self):
        self.assertEqual(parse_origins(""), [])


class CorsTests(SimpleTestCase):
    @override_settings(CORS_ALLOWED_ORIGINS=[ORIGIN])
    def test_allowed_origin_is_echoed(self):
        response = self.client.options("/api/plan", **PREFLIGHT_HEADERS)
        self.assertEqual(response["Access-Control-Allow-Origin"], ORIGIN)

    @override_settings(CORS_ALLOWED_ORIGINS=[ORIGIN])
    def test_disallowed_origin_gets_no_header(self):
        response = self.client.options(
            "/api/plan", **{**PREFLIGHT_HEADERS, "HTTP_ORIGIN": "https://evil.example.com"}
        )
        self.assertNotIn("Access-Control-Allow-Origin", response)

    @override_settings(CORS_ALLOWED_ORIGINS=[ORIGIN])
    def test_allowed_origin_on_non_api_path_gets_no_header(self):
        response = self.client.get("/admin/login/", HTTP_ORIGIN=ORIGIN)
        self.assertNotIn("Access-Control-Allow-Origin", response)

    @override_settings(CORS_ALLOWED_ORIGINS=[ORIGIN])
    def test_preflight_allows_post_and_content_type(self):
        response = self.client.options("/api/plan", **PREFLIGHT_HEADERS)
        self.assertIn("POST", response["Access-Control-Allow-Methods"])
        self.assertIn("content-type", response["Access-Control-Allow-Headers"].lower())

    @override_settings(CORS_ALLOWED_ORIGINS=[])
    def test_no_origins_configured_means_no_cross_origin_access(self):
        response = self.client.options("/api/plan", **PREFLIGHT_HEADERS)
        self.assertNotIn("Access-Control-Allow-Origin", response)
