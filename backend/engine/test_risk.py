import pytest

from risk import Level, classify, classify_components


def _calm(**overrides):
    values = {"wind_mph": 0, "rain_in_hr": 0, "snow_in_hr": 0, "load_lb": 0}
    values.update(overrides)
    return values


@pytest.mark.parametrize(
    ("wind", "expected"),
    [
        (0, Level.LOW),
        (24.99, Level.LOW),
        (25, Level.MODERATE),
        (25.01, Level.MODERATE),
        (34.99, Level.MODERATE),
        (35, Level.HIGH),
        (35.01, Level.HIGH),
        (44.99, Level.HIGH),
        (45, Level.SEVERE),
        (45.01, Level.SEVERE),
        (54.99, Level.SEVERE),
        (55, Level.NO_TRAVEL),
        (55.01, Level.NO_TRAVEL),
    ],
)
def test_wind_bands(wind, expected):
    assert classify_components(**_calm(wind_mph=wind))["wind"] == expected
    assert classify(**_calm(wind_mph=wind)) == expected


@pytest.mark.parametrize(
    ("rain", "expected"),
    [
        (0, Level.LOW),
        (0.0999, Level.LOW),
        (0.10, Level.MODERATE),
        (0.2499, Level.MODERATE),
        (0.25, Level.HIGH),
        (0.4999, Level.HIGH),
        (0.50, Level.SEVERE),
        (1.00, Level.SEVERE),
        (1.01, Level.NO_TRAVEL),
    ],
)
def test_rain_bands(rain, expected):
    assert classify_components(**_calm(rain_in_hr=rain))["rain"] == expected
    assert classify(**_calm(rain_in_hr=rain)) == expected


@pytest.mark.parametrize(
    ("snow", "expected"),
    [
        (0, Level.LOW),
        (0.4999, Level.LOW),
        (0.5, Level.MODERATE),
        (0.9999, Level.MODERATE),
        (1.0, Level.HIGH),
        (1.9999, Level.HIGH),
        (2.0, Level.SEVERE),
        (3.0, Level.SEVERE),
        (3.01, Level.NO_TRAVEL),
    ],
)
def test_snow_bands(snow, expected):
    assert classify_components(**_calm(snow_in_hr=snow))["snow"] == expected
    assert classify(**_calm(snow_in_hr=snow)) == expected


@pytest.mark.parametrize(
    ("wind", "load", "expected"),
    [
        (45, 30000, Level.SEVERE),
        (45, 29999, Level.SEVERE),
        (45, 30000.01, Level.NO_TRAVEL),
        (54.99, 30000, Level.SEVERE),
        (54.99, 30001, Level.NO_TRAVEL),
        (44.99, 30001, Level.HIGH),
        (44.99, 40000, Level.HIGH),
        (35, 40000, Level.HIGH),
        (35, 40001, Level.SEVERE),
        (44.99, 40001, Level.SEVERE),
        (34.99, 50000, Level.MODERATE),
        (25, 100000, Level.MODERATE),
        (55, 0, Level.NO_TRAVEL),
        (60, 0, Level.NO_TRAVEL),
    ],
)
def test_load_rules_at_thresholds(wind, load, expected):
    assert classify_components(**_calm(wind_mph=wind, load_lb=load))["load_adjusted_wind"] == expected
    assert classify(**_calm(wind_mph=wind, load_lb=load)) == expected


def test_load_below_thresholds_keeps_wind_band():
    components = classify_components(wind_mph=50, rain_in_hr=0, snow_in_hr=0, load_lb=30000)
    assert components["wind"] == Level.SEVERE
    assert components["load_adjusted_wind"] == Level.SEVERE
    assert components["overall"] == Level.SEVERE


def test_load_adjusted_wind_is_reported_separately_from_raw_wind():
    components = classify_components(wind_mph=40, rain_in_hr=0, snow_in_hr=0, load_lb=50000)
    assert components["wind"] == Level.HIGH
    assert components["load_adjusted_wind"] == Level.SEVERE


def test_load_does_not_change_rain_or_snow():
    components = classify_components(wind_mph=0, rain_in_hr=0.3, snow_in_hr=1.5, load_lb=60000)
    assert components["rain"] == Level.HIGH
    assert components["snow"] == Level.HIGH
    assert components["load_adjusted_wind"] == Level.LOW
    assert components["overall"] == Level.HIGH


def test_no_travel_rain_with_heavy_load_and_calm_wind():
    components = classify_components(wind_mph=0, rain_in_hr=2.0, snow_in_hr=0, load_lb=100000)
    assert components["rain"] == Level.NO_TRAVEL
    assert components["load_adjusted_wind"] == Level.LOW
    assert components["overall"] == Level.NO_TRAVEL


def test_load_rule_raises_wind_without_touching_rain_or_snow():
    components = classify_components(wind_mph=40, rain_in_hr=0.05, snow_in_hr=0.1, load_lb=50000)
    assert components["rain"] == Level.LOW
    assert components["snow"] == Level.LOW
    assert components["overall"] == Level.SEVERE


def test_worst_component_wins():
    assert classify(wind_mph=30, rain_in_hr=0.6, snow_in_hr=0, load_lb=0) == Level.SEVERE
    assert classify(wind_mph=20, rain_in_hr=0.05, snow_in_hr=2.5, load_lb=0) == Level.SEVERE
    assert classify(wind_mph=40, rain_in_hr=0.3, snow_in_hr=0, load_lb=0) == Level.HIGH
    assert classify(wind_mph=60, rain_in_hr=0, snow_in_hr=0, load_lb=0) == Level.NO_TRAVEL
    assert classify(wind_mph=0, rain_in_hr=0, snow_in_hr=3.5, load_lb=0) == Level.NO_TRAVEL


def test_all_calm_is_low():
    assert classify(wind_mph=0, rain_in_hr=0, snow_in_hr=0, load_lb=0) == Level.LOW


def test_all_components_moderate_overall_moderate():
    assert classify(wind_mph=25, rain_in_hr=0.10, snow_in_hr=0.5, load_lb=0) == Level.MODERATE


def test_components_keys():
    components = classify_components(wind_mph=0, rain_in_hr=0, snow_in_hr=0, load_lb=0)
    assert set(components) == {"wind", "rain", "snow", "load_adjusted_wind", "overall"}
    assert all(isinstance(level, Level) for level in components.values())


def test_classify_matches_components_overall():
    args = dict(wind_mph=46, rain_in_hr=0.3, snow_in_hr=0.7, load_lb=35000)
    assert classify(**args) == classify_components(**args)["overall"]


@pytest.mark.parametrize(
    "bad",
    [
        {"wind_mph": -1},
        {"rain_in_hr": -0.01},
        {"snow_in_hr": -0.5},
        {"load_lb": -1},
    ],
)
def test_negative_input_raises(bad):
    with pytest.raises(ValueError):
        classify(**_calm(**bad))
    with pytest.raises(ValueError):
        classify_components(**_calm(**bad))


def test_nan_input_raises():
    with pytest.raises(ValueError):
        classify(**_calm(wind_mph=float("nan")))
