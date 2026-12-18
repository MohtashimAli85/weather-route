import json
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass

from routing.client import RoutingError

GEOCODE_URL = "https://api.heigit.org/pelias/v1/search"


@dataclass(frozen=True)
class Place:
    label: str
    lat: float
    lon: float


def search(text, *, api_key, size=5, timeout=20.0):
    if not text or not text.strip():
        raise ValueError("text is required")
    if not api_key:
        raise ValueError("api_key is required")
    if not isinstance(size, int) or not 1 <= size <= 10:
        raise ValueError("size must be between 1 and 10")

    query = urllib.parse.urlencode({"text": text, "boundary.country": "US", "size": size})
    request = urllib.request.Request(
        f"{GEOCODE_URL}?{query}",
        method="GET",
        headers={
            "Authorization": api_key,
            "Accept": "application/json, application/geo+json",
        },
    )

    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
    except urllib.error.HTTPError as error:
        raise RoutingError(f"openrouteservice geocode returned HTTP {error.code}") from None
    except urllib.error.URLError as error:
        raise RoutingError(f"geocode request failed: {error.reason}") from None
    except TimeoutError:
        raise RoutingError("geocode request timed out") from None

    try:
        payload = json.loads(raw)
        places = [
            Place(
                label=str(feature["properties"]["label"]),
                lat=float(feature["geometry"]["coordinates"][1]),
                lon=float(feature["geometry"]["coordinates"][0]),
            )
            for feature in payload["features"]
        ]
    except (ValueError, KeyError, IndexError, TypeError):
        raise RoutingError("geocode returned an unexpected response") from None

    return places
