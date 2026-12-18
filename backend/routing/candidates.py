import math
from concurrent.futures import ThreadPoolExecutor

from engine.sampling import haversine_miles
from routing.spur import trim_spurs

MILES_PER_DEG_LAT = 69.0
SAMPLE_POINTS = 200


def detour_waypoints(origin, destination, offset_ratio=0.2):
    (lat1, lon1), (lat2, lon2) = origin, destination
    mid_lat = (lat1 + lat2) / 2
    mid_lon = (lon1 + lon2) / 2
    distance = haversine_miles(lat1, lon1, lat2, lon2)
    lon_scale = MILES_PER_DEG_LAT * math.cos(math.radians(mid_lat))

    dx = (lon2 - lon1) * lon_scale
    dy = (lat2 - lat1) * MILES_PER_DEG_LAT
    norm = math.hypot(dx, dy)
    if norm == 0:
        return (mid_lat, mid_lon), (mid_lat, mid_lon)

    offset = offset_ratio * distance
    px = -dy / norm * offset
    py = dx / norm * offset

    left = (mid_lat + py / MILES_PER_DEG_LAT, mid_lon + px / lon_scale)
    right = (mid_lat - py / MILES_PER_DEG_LAT, mid_lon - px / lon_scale)
    return left, right


def build_candidates(origin, destination, fetch):
    left, right = detour_waypoints(origin, destination)
    with ThreadPoolExecutor(max_workers=4) as executor:
        futures = [
            executor.submit(fetch, [origin, destination], "fastest"),
            executor.submit(fetch, [origin, destination], "shortest"),
            executor.submit(fetch, [origin, left, destination], "fastest"),
            executor.submit(fetch, [origin, right, destination], "fastest"),
        ]
        fastest, shortest, left_route, right_route = [future.result() for future in futures]
    return [fastest, shortest, trim_spurs(left_route), trim_spurs(right_route)]


def _sample(coords):
    n = len(coords)
    if n <= SAMPLE_POINTS:
        return list(coords)
    step = (n - 1) / (SAMPLE_POINTS - 1)
    return [coords[round(i * step)] for i in range(SAMPLE_POINTS)]


def overlap_share(route, other, threshold_miles=5.0):
    points = _sample(route.coords)
    others = _sample(other.coords)
    if not points or not others:
        return 0.0

    lat_window = threshold_miles / MILES_PER_DEG_LAT
    hits = 0
    for plat, plon in points:
        for qlat, qlon in others:
            if abs(plat - qlat) > lat_window:
                continue
            if haversine_miles(plat, plon, qlat, qlon) <= threshold_miles:
                hits += 1
                break
    return hits / len(points)


def select_distinct(routes, limit=3, max_overlap=0.8, threshold_miles=5.0):
    kept = []
    for candidate in routes:
        if len(kept) >= limit:
            break
        if all(
            overlap_share(candidate, k, threshold_miles) < max_overlap
            and overlap_share(k, candidate, threshold_miles) < max_overlap
            for k in kept
        ):
            kept.append(candidate)
    return kept
