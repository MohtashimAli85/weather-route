import json
import urllib.error
import urllib.request
from dataclasses import dataclass

DIRECTIONS_URL = "https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson"
PREFERENCES = ("fastest", "shortest")


class RoutingError(Exception):
    pass


@dataclass(frozen=True)
class Step:
    start: int
    end: int
    distance_m: float
    duration_s: float


@dataclass(frozen=True)
class Route:
    coords: tuple[tuple[float, float], ...]
    distance_m: float
    duration_s: float
    steps: tuple[Step, ...] = ()


def directions(points, *, preference, api_key, timeout=60.0):
    if preference not in PREFERENCES:
        raise ValueError(f"preference must be one of {PREFERENCES}, got {preference!r}")
    if len(points) < 2:
        raise ValueError("at least two points are required")
    if not api_key:
        raise ValueError("api_key is required")

    body = json.dumps(
        {
            "coordinates": [[lon, lat] for lat, lon in points],
            "radiuses": [-1] * len(points),
            "preference": preference,
            "units": "m",
        }
    ).encode("utf-8")
    request = urllib.request.Request(
        DIRECTIONS_URL,
        data=body,
        method="POST",
        headers={
            "Authorization": api_key,
            "Content-Type": "application/json",
            "Accept": "application/json, application/geo+json",
        },
    )

    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        raise RoutingError(f"openrouteservice returned HTTP {error.code}") from None
    except urllib.error.URLError as error:
        raise RoutingError(f"openrouteservice request failed: {error.reason}") from None
    except TimeoutError:
        raise RoutingError("openrouteservice request timed out") from None

    try:
        payload = json.loads(raw)
        feature = payload["features"][0]
        coords = tuple(
            (float(lat), float(lon)) for lon, lat in feature["geometry"]["coordinates"]
        )
        summary = feature["properties"]["summary"]
        distance_m = float(summary["distance"])
        duration_s = float(summary["duration"])
        segments = feature["properties"].get("segments", [])
        steps = tuple(
            Step(
                start=int(step["way_points"][0]),
                end=int(step["way_points"][1]),
                distance_m=float(step["distance"]),
                duration_s=float(step["duration"]),
            )
            for segment in segments
            for step in segment.get("steps", [])
        )
    except (ValueError, KeyError, IndexError, TypeError, AttributeError):
        raise RoutingError("openrouteservice returned an unexpected response") from None

    return Route(coords=coords, distance_m=distance_m, duration_s=duration_s, steps=steps)
