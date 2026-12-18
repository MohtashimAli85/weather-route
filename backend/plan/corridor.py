import math

from engine.sampling import haversine_miles

MAX_POINTS = 150
RADIUS_MILES = 30.0
MILES_PER_DEG_LAT = 69.0
ROUTE_SAMPLE = 300


def _sample(route):
    n = len(route)
    if n <= ROUTE_SAMPLE:
        return list(route)
    last = n - 1
    return [route[round(i * last / (ROUTE_SAMPLE - 1))] for i in range(ROUTE_SAMPLE)]


def _axis_indices(lo, hi, step):
    return range(math.ceil(lo / step), math.floor(hi / step) + 1)


def corridor_points(routes_coords, *, max_points=MAX_POINTS, radius_miles=RADIUS_MILES):
    all_vertices = [vertex for route in routes_coords for vertex in route]
    if not all_vertices:
        return []

    lats = [lat for lat, _ in all_vertices]
    lons = [lon for _, lon in all_vertices]
    mid_lat = (min(lats) + max(lats)) / 2
    pad_lat = radius_miles / MILES_PER_DEG_LAT
    pad_lon = radius_miles / (MILES_PER_DEG_LAT * math.cos(math.radians(mid_lat)))
    min_lat, max_lat = min(lats) - pad_lat, max(lats) + pad_lat
    min_lon, max_lon = min(lons) - pad_lon, max(lons) + pad_lon

    step = 0.25
    while len(_axis_indices(min_lat, max_lat, step)) * len(_axis_indices(min_lon, max_lon, step)) > max_points:
        step *= 1.5

    sampled = [vertex for route in routes_coords for vertex in _sample(route)]

    kept = []
    for i in _axis_indices(min_lat, max_lat, step):
        grid_lat = round(i * step, 4)
        nearby = [(lat, lon) for lat, lon in sampled if abs(lat - grid_lat) * MILES_PER_DEG_LAT <= radius_miles]
        if not nearby:
            continue
        for j in _axis_indices(min_lon, max_lon, step):
            grid_lon = round(j * step, 4)
            if any(haversine_miles(grid_lat, grid_lon, lat, lon) <= radius_miles for lat, lon in nearby):
                kept.append((grid_lat, grid_lon))

    kept.sort()
    return kept[:max_points]
