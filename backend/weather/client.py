import json
import urllib.error
import urllib.parse
import urllib.request
from bisect import bisect_left
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
MAX_LOCATIONS_PER_REQUEST = 100


class WeatherError(Exception):
    pass


@dataclass(frozen=True)
class Series:
    times: tuple[datetime, ...]
    wind_mph: tuple[float | None, ...]
    rain_in: tuple[float | None, ...]
    snow_in: tuple[float | None, ...]


def build_url(lats, lons, start, end):
    query = urllib.parse.urlencode(
        {
            "latitude": ",".join(f"{lat:.4f}" for lat in lats),
            "longitude": ",".join(f"{lon:.4f}" for lon in lons),
            "hourly": "wind_speed_10m,rain,snowfall",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timezone": "UTC",
            "start_date": start.date().isoformat(),
            "end_date": end.date().isoformat(),
        }
    )
    return f"{FORECAST_URL}?{query}"


def _optional_floats(values):
    return tuple(None if value is None else float(value) for value in values)


def parse_response(payload, count):
    if isinstance(payload, dict):
        items = [payload]
    elif isinstance(payload, list):
        items = payload
    else:
        raise WeatherError("open-meteo returned an unexpected response")
    if len(items) != count:
        raise WeatherError("open-meteo returned an unexpected number of locations")

    try:
        series = []
        for item in items:
            hourly = item["hourly"]
            times = tuple(
                datetime.fromisoformat(stamp).replace(tzinfo=timezone.utc) for stamp in hourly["time"]
            )
            series.append(
                Series(
                    times=times,
                    wind_mph=_optional_floats(hourly["wind_speed_10m"]),
                    rain_in=_optional_floats(hourly["rain"]),
                    snow_in=_optional_floats(hourly["snowfall"]),
                )
            )
    except (KeyError, TypeError, ValueError):
        raise WeatherError("open-meteo returned an unexpected response") from None
    return series


def _fetch(lats, lons, start, end, timeout):
    url = build_url(lats, lons, start, end)
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        raise WeatherError(f"open-meteo returned HTTP {error.code}") from None
    except urllib.error.URLError as error:
        raise WeatherError(f"open-meteo request failed: {error.reason}") from None
    except TimeoutError:
        raise WeatherError("open-meteo request timed out") from None

    try:
        payload = json.loads(raw)
    except ValueError:
        raise WeatherError("open-meteo returned invalid JSON") from None
    return parse_response(payload, len(lats))


def forecast(points, start, end, *, timeout=20.0):
    if not points:
        return []

    unique = {}
    for lat, lon in points:
        unique.setdefault((round(lat, 2), round(lon, 2)), (lat, lon))
    keys = list(unique)
    chunks = [keys[i : i + MAX_LOCATIONS_PER_REQUEST] for i in range(0, len(keys), MAX_LOCATIONS_PER_REQUEST)]

    def fetch_chunk(chunk):
        return _fetch(
            [unique[key][0] for key in chunk],
            [unique[key][1] for key in chunk],
            start,
            end,
            timeout,
        )

    with ThreadPoolExecutor(max_workers=max(1, len(chunks))) as pool:
        results = list(pool.map(fetch_chunk, chunks))

    by_key = {key: series for chunk, batch in zip(chunks, results) for key, series in zip(chunk, batch)}
    return [by_key[(round(lat, 2), round(lon, 2))] for lat, lon in points]


def value_at(series, eta):
    if not series.times:
        raise ValueError("series has no hours")

    utc_eta = eta.astimezone(timezone.utc)
    stamp = utc_eta.replace(minute=0, second=0, microsecond=0)
    if stamp < utc_eta:
        stamp += timedelta(hours=1)

    index = min(max(bisect_left(series.times, stamp), 0), len(series.times) - 1)
    wind = series.wind_mph[index]
    rain = series.rain_in[index]
    snow = series.snow_in[index]
    return (
        0.0 if wind is None else wind,
        0.0 if rain is None else rain,
        0.0 if snow is None else snow,
    )
