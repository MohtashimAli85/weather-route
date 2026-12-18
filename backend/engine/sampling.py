import bisect
import math
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

EARTH_RADIUS_MILES = 3958.8
VALID_INTERVALS = (10, 25, 50)
END_TOLERANCE_MILES = 0.01


@dataclass
class Checkpoint:
    index: int
    lat: float
    lon: float
    mile: float
    eta: datetime
    miles_covered: float


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = phi2 - phi1
    dlmb = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlmb / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(min(1.0, math.sqrt(a)))


def _cumulative_miles(coords: list[tuple[float, float]]) -> list[float]:
    cum = [0.0]
    for (lat1, lon1), (lat2, lon2) in zip(coords, coords[1:]):
        cum.append(cum[-1] + haversine_miles(lat1, lon1, lat2, lon2))
    return cum


def _position_at(coords: list[tuple[float, float]], cum: list[float], mile: float) -> tuple[float, float]:
    j = min(max(bisect.bisect_right(cum, mile) - 1, 0), len(coords) - 2)
    seg = cum[j + 1] - cum[j]
    f = min(max((mile - cum[j]) / seg, 0.0), 1.0) if seg > 0 else 0.0
    (lat1, lon1), (lat2, lon2) = coords[j], coords[j + 1]
    return lat1 + f * (lat2 - lat1), lon1 + f * (lon2 - lon1)


def sample_checkpoints(
    coords: list[tuple[float, float]],
    total_duration_s: float,
    departure: datetime,
    interval_miles: float,
    *,
    time_offset: Callable[[float], float] | None = None,
) -> list[Checkpoint]:
    if interval_miles not in VALID_INTERVALS:
        raise ValueError(f"interval_miles must be one of {VALID_INTERVALS}, got {interval_miles}")
    if departure.tzinfo is None or departure.utcoffset() is None:
        raise ValueError("departure must be timezone-aware")
    if len(coords) < 2:
        raise ValueError("route needs at least 2 coordinates")

    cum = _cumulative_miles(coords)
    total = cum[-1]
    if total <= 0:
        raise ValueError("route has zero total length")

    miles = [0.0]
    k = 1
    while k * interval_miles < total - END_TOLERANCE_MILES:
        miles.append(float(k * interval_miles))
        k += 1
    miles.append(total)

    departure_utc = departure.astimezone(timezone.utc)
    last = len(miles) - 1
    checkpoints = []
    for i, mile in enumerate(miles):
        lat, lon = _position_at(coords, cum, mile)
        left = 0.0 if i == 0 else (miles[i - 1] + mile) / 2
        right = total if i == last else (mile + miles[i + 1]) / 2
        drive = total_duration_s * mile / total
        eta = departure_utc + timedelta(seconds=time_offset(drive) if time_offset else drive)
        checkpoints.append(Checkpoint(i, lat, lon, mile, eta, right - left))
    return checkpoints
