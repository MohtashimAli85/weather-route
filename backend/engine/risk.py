import math
from enum import IntEnum


class Level(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


def _wind_level(wind_mph: float) -> Level:
    if wind_mph < 25:
        return Level.LOW
    if wind_mph < 35:
        return Level.MODERATE
    if wind_mph < 45:
        return Level.HIGH
    if wind_mph < 55:
        return Level.SEVERE
    return Level.NO_TRAVEL


def _rain_level(rain_in_hr: float) -> Level:
    if rain_in_hr < 0.10:
        return Level.LOW
    if rain_in_hr < 0.25:
        return Level.MODERATE
    if rain_in_hr < 0.50:
        return Level.HIGH
    if rain_in_hr <= 1.00:
        return Level.SEVERE
    return Level.NO_TRAVEL


def _snow_level(snow_in_hr: float) -> Level:
    if snow_in_hr < 0.5:
        return Level.LOW
    if snow_in_hr < 1.0:
        return Level.MODERATE
    if snow_in_hr < 2.0:
        return Level.HIGH
    if snow_in_hr <= 3.0:
        return Level.SEVERE
    return Level.NO_TRAVEL


def _load_adjusted_wind_level(wind_mph: float, load_lb: float) -> Level:
    level = _wind_level(wind_mph)
    if 45 <= wind_mph < 55 and load_lb > 30000:
        level = max(level, Level.NO_TRAVEL)
    elif 35 <= wind_mph < 45 and load_lb > 40000:
        level = max(level, Level.SEVERE)
    return level


def _validate(**values: float) -> None:
    for name, value in values.items():
        if math.isnan(value) or value < 0:
            raise ValueError(f"{name} must be a non-negative number, got {value}")


def classify_components(
    wind_mph: float, rain_in_hr: float, snow_in_hr: float, load_lb: float
) -> dict[str, Level]:
    _validate(wind_mph=wind_mph, rain_in_hr=rain_in_hr, snow_in_hr=snow_in_hr, load_lb=load_lb)
    wind = _wind_level(wind_mph)
    rain = _rain_level(rain_in_hr)
    snow = _snow_level(snow_in_hr)
    load_adjusted_wind = _load_adjusted_wind_level(wind_mph, load_lb)
    overall = max(load_adjusted_wind, rain, snow)
    return {
        "wind": wind,
        "rain": rain,
        "snow": snow,
        "load_adjusted_wind": load_adjusted_wind,
        "overall": overall,
    }


def classify(wind_mph: float, rain_in_hr: float, snow_in_hr: float, load_lb: float) -> Level:
    return classify_components(wind_mph, rain_in_hr, snow_in_hr, load_lb)["overall"]
