import math
from collections import defaultdict

from engine.sampling import haversine_miles

MAX_POINTS = 600
RADIUS_MILES = 30.0
MILES_PER_DEG_LAT = 69.0
ROUTE_SAMPLE = 300
MIN_SPACING_MILES = 5.0
SPACING_GROWTH = 1.1


def _sample(route):
    n = len(route)
    if n <= ROUTE_SAMPLE:
        return list(route)
    last = n - 1
    return [route[round(i * last / (ROUTE_SAMPLE - 1))] for i in range(ROUTE_SAMPLE)]


def _route_length_miles(route):
    return sum(haversine_miles(a[0], a[1], b[0], b[1]) for a, b in zip(route, route[1:]))


def _axis(lo, hi, step):
    return [i * step for i in range(math.ceil(lo / step), math.floor(hi / step) + 1)]


def _covered(sampled, lat_values, lon_values, radius_miles):
    lat_bucket = radius_miles / MILES_PER_DEG_LAT
    max_abs_lat = max(abs(lat) for lat, _ in sampled) + lat_bucket
    lon_bucket = radius_miles / (MILES_PER_DEG_LAT * math.cos(math.radians(max_abs_lat)))

    buckets = defaultdict(list)
    for lat, lon in sampled:
        buckets[(math.floor(lat / lat_bucket), math.floor(lon / lon_bucket))].append((lat, lon))

    kept = []
    for lat in lat_values:
        row = math.floor(lat / lat_bucket)
        for lon in lon_values:
            col = math.floor(lon / lon_bucket)
            near = [
                vertex
                for di in (-1, 0, 1)
                for dj in (-1, 0, 1)
                for vertex in buckets.get((row + di, col + dj), ())
            ]
            if any(haversine_miles(lat, lon, v_lat, v_lon) <= radius_miles for v_lat, v_lon in near):
                kept.append((lat, lon))
    return kept


def _layout(routes_coords, max_points, radius_miles):
    sampled = [vertex for route in routes_coords for vertex in _sample(route)]
    lats = [lat for lat, _ in sampled]
    lons = [lon for _, lon in sampled]
    mid_lat = (min(lats) + max(lats)) / 2
    pad_lat = radius_miles / MILES_PER_DEG_LAT
    pad_lon = radius_miles / (MILES_PER_DEG_LAT * math.cos(math.radians(mid_lat)))
    min_lat, max_lat = min(lats) - pad_lat, max(lats) + pad_lat
    min_lon, max_lon = min(lons) - pad_lon, max(lons) + pad_lon

    length = sum(_route_length_miles(_sample(route)) for route in routes_coords)
    area = length * 2 * radius_miles
    spacing = max(MIN_SPACING_MILES, math.sqrt(area / max_points))
    while True:
        lat_step = spacing / MILES_PER_DEG_LAT
        lon_step = spacing / (MILES_PER_DEG_LAT * math.cos(math.radians(mid_lat)))
        lat_values = _axis(min_lat, max_lat, lat_step)
        lon_values = _axis(min_lon, max_lon, lon_step)
        kept = _covered(sampled, lat_values, lon_values, radius_miles)
        if len(kept) <= max_points:
            return sampled, lat_values, lon_values, kept
        spacing *= SPACING_GROWTH


def corridor_points(routes_coords, *, max_points=MAX_POINTS, radius_miles=RADIUS_MILES):
    if not any(route for route in routes_coords):
        return []
    _, _, _, kept = _layout(routes_coords, max_points, radius_miles)
    return [(round(lat, 4), round(lon, 4)) for lat, lon in kept]
