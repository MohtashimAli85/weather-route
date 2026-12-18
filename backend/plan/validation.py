import math
from dataclasses import dataclass
from datetime import datetime

ALLOWED_INTERVALS = (10, 25, 50)
DEFAULT_INTERVAL = 25


@dataclass(frozen=True)
class PlanRequest:
    origin: tuple[float, float]
    destination: tuple[float, float]
    departure: datetime
    load_lb: float
    interval_miles: int


def _require(data, key):
    if key not in data:
        raise ValueError(f"missing required field: {key}")
    return data[key]


def _parse_point(value, key):
    if not isinstance(value, str):
        raise ValueError(f"{key} must be a \"lat,lon\" string")
    parts = value.split(",")
    if len(parts) != 2:
        raise ValueError(f"{key} must be a \"lat,lon\" string")
    try:
        lat = float(parts[0].strip())
        lon = float(parts[1].strip())
    except ValueError:
        raise ValueError(f"{key} must contain numeric coordinates") from None
    if not -90 <= lat <= 90:
        raise ValueError(f"{key} latitude must be between -90 and 90")
    if not -180 <= lon <= 180:
        raise ValueError(f"{key} longitude must be between -180 and 180")
    return (lat, lon)


def _parse_departure(value):
    if not isinstance(value, str):
        raise ValueError("departure must be an ISO 8601 string")
    try:
        departure = datetime.fromisoformat(value)
    except ValueError:
        raise ValueError("departure must be an ISO 8601 datetime") from None
    if departure.tzinfo is None or departure.utcoffset() is None:
        raise ValueError("departure must include a timezone offset")
    return departure


def _parse_number(value, key):
    if isinstance(value, bool):
        raise ValueError(f"{key} must be a number")
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        try:
            return float(value.strip())
        except ValueError:
            raise ValueError(f"{key} must be a number") from None
    raise ValueError(f"{key} must be a number")


def _parse_load(value):
    load = _parse_number(value, "load_lb")
    if not math.isfinite(load) or load <= 0:
        raise ValueError("load_lb must be a finite number greater than 0")
    return load


def _parse_interval(value):
    if value is None:
        return DEFAULT_INTERVAL
    interval = _parse_number(value, "interval_miles")
    if interval not in ALLOWED_INTERVALS:
        raise ValueError("interval_miles must be one of 10, 25 or 50")
    return int(interval)


def parse_plan_request(data):
    if not isinstance(data, dict):
        raise ValueError("request body must be a JSON object")
    return PlanRequest(
        origin=_parse_point(_require(data, "origin"), "origin"),
        destination=_parse_point(_require(data, "destination"), "destination"),
        departure=_parse_departure(_require(data, "departure")),
        load_lb=_parse_load(_require(data, "load_lb")),
        interval_miles=_parse_interval(data.get("interval_miles")),
    )
