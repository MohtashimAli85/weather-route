import json
import unittest
import urllib.error
import urllib.parse
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from weather.client import (
    MAX_LOCATIONS_PER_REQUEST,
    Series,
    WeatherError,
    build_url,
    forecast,
    parse_response,
    value_at,
)

START = datetime(2026, 12, 20, 0, 0, tzinfo=timezone.utc)
END = datetime(2026, 12, 21, 0, 0, tzinfo=timezone.utc)
TIMES = ["2026-12-20T08:00", "2026-12-20T09:00", "2026-12-20T10:00"]


def hourly_item(lat):
    return {
        "hourly": {
            "time": TIMES,
            "wind_speed_10m": [lat, lat + 1, lat + 2],
            "rain": [0.1, None, 0.3],
            "snowfall": [0.0, 0.0, None],
        }
    }


class FakeResponse:
    def __init__(self, body):
        self._body = body if isinstance(body, bytes) else json.dumps(body).encode("utf-8")

    def read(self):
        return self._body

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False


def fake_urlopen(url, timeout=None):
    query = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
    lats = [float(value) for value in query["latitude"][0].split(",")]
    items = [hourly_item(lat) for lat in lats]
    body = items[0] if len(items) == 1 else items
    return FakeResponse(body)


def make_series(wind=(1.0, 2.0, 3.0), rain=(0.1, None, 0.3), snow=(0.0, 0.0, 0.0)):
    return Series(
        times=tuple(datetime(2026, 12, 20, hour, tzinfo=timezone.utc) for hour in (8, 9, 10)),
        wind_mph=wind,
        rain_in=rain,
        snow_in=snow,
    )


class BuildUrlTest(unittest.TestCase):
    def test_contains_locations_fields_units_and_timezone(self):
        url = build_url([52.5, 48.85], [13.4, 2.35], START, END)
        self.assertTrue(url.startswith("https://api.open-meteo.com/v1/forecast?"))
        query = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)
        self.assertEqual(query["latitude"], ["52.5000,48.8500"])
        self.assertEqual(query["longitude"], ["13.4000,2.3500"])
        self.assertEqual(query["hourly"], ["wind_speed_10m,rain,snowfall"])
        self.assertEqual(query["wind_speed_unit"], ["mph"])
        self.assertEqual(query["precipitation_unit"], ["inch"])
        self.assertEqual(query["timezone"], ["UTC"])
        self.assertEqual(query["start_date"], ["2026-12-20"])
        self.assertEqual(query["end_date"], ["2026-12-21"])


class ParseResponseTest(unittest.TestCase):
    def test_accepts_list_for_multiple_locations(self):
        series = parse_response([hourly_item(1.0), hourly_item(5.0)], 2)
        self.assertEqual(len(series), 2)
        self.assertEqual(series[1].wind_mph, (5.0, 6.0, 7.0))
        self.assertEqual(series[0].rain_in, (0.1, None, 0.3))
        self.assertEqual(series[0].snow_in, (0.0, 0.0, None))
        self.assertEqual(series[0].times[0], datetime(2026, 12, 20, 8, tzinfo=timezone.utc))

    def test_accepts_single_dict_for_one_location(self):
        series = parse_response(hourly_item(3.0), 1)
        self.assertEqual(len(series), 1)
        self.assertEqual(series[0].wind_mph, (3.0, 4.0, 5.0))

    def test_count_mismatch_raises(self):
        with self.assertRaises(WeatherError):
            parse_response([hourly_item(1.0)], 2)


class ForecastTest(unittest.TestCase):
    def test_duplicates_keep_output_aligned_with_input(self):
        points = [(52.52, 13.40), (48.85, 2.35), (52.521, 13.401)]
        with patch("weather.client.urllib.request.urlopen", side_effect=fake_urlopen) as urlopen:
            result = forecast(points, START, END)
        self.assertEqual(urlopen.call_count, 1)
        self.assertEqual(len(result), 3)
        self.assertEqual(result[0].wind_mph, (52.52, 53.52, 54.52))
        self.assertEqual(result[1].wind_mph, (48.85, 49.85, 50.85))
        self.assertEqual(result[2], result[0])

    def test_splits_150_unique_points_into_two_requests(self):
        points = [(10 + i * 0.1, 20.0) for i in range(150)]
        self.assertEqual(MAX_LOCATIONS_PER_REQUEST, 100)
        with patch("weather.client.urllib.request.urlopen", side_effect=fake_urlopen) as urlopen:
            result = forecast(points, START, END)
        self.assertEqual(urlopen.call_count, 2)
        self.assertEqual(len(result), 150)
        self.assertEqual(result[149].wind_mph[0], round(10 + 149 * 0.1, 4))

    def test_empty_points_returns_empty_list(self):
        with patch("weather.client.urllib.request.urlopen") as urlopen:
            self.assertEqual(forecast([], START, END), [])
        urlopen.assert_not_called()

    def test_http_error_raises_weather_error(self):
        error = urllib.error.HTTPError("https://api.open-meteo.com", 500, "boom", None, None)
        with patch("weather.client.urllib.request.urlopen", side_effect=error):
            with self.assertRaises(WeatherError):
                forecast([(52.5, 13.4)], START, END)

    def test_url_error_raises_weather_error(self):
        with patch("weather.client.urllib.request.urlopen", side_effect=urllib.error.URLError("down")):
            with self.assertRaises(WeatherError):
                forecast([(52.5, 13.4)], START, END)


class ValueAtTest(unittest.TestCase):
    def test_eta_between_hours_uses_next_hour(self):
        eta = datetime(2026, 12, 20, 8, 30, tzinfo=timezone.utc)
        self.assertEqual(value_at(make_series(), eta), (2.0, 0.0, 0.0))

    def test_eta_exactly_on_hour_uses_that_hour(self):
        eta = datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)
        self.assertEqual(value_at(make_series(), eta), (2.0, 0.0, 0.0))

    def test_none_rain_becomes_zero(self):
        eta = datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)
        self.assertEqual(value_at(make_series(rain=(0.1, None, 0.3)), eta)[1], 0.0)

    def test_eta_beyond_last_hour_clamps_to_last(self):
        eta = datetime(2026, 12, 20, 12, 0, tzinfo=timezone.utc)
        self.assertEqual(value_at(make_series(), eta), (3.0, 0.3, 0.0))

    def test_eta_before_first_hour_clamps_to_first(self):
        eta = datetime(2026, 12, 20, 6, 0, tzinfo=timezone.utc)
        self.assertEqual(value_at(make_series(), eta), (1.0, 0.1, 0.0))

    def test_empty_series_raises(self):
        empty = Series(times=(), wind_mph=(), rain_in=(), snow_in=())
        with self.assertRaises(ValueError):
            value_at(empty, START)


if __name__ == "__main__":
    unittest.main()
