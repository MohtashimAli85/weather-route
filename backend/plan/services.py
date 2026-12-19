import threading
import time
from datetime import timedelta, timezone

from routing.client import directions as ors_directions
from routing.candidates import build_candidates, select_distinct
from engine.hos import elapsed_s, schedule
from engine.sampling import sample_checkpoints
from engine.risk import Level, classify_components
from engine.ranking import ScoredCheckpoint, score_route, recommend
from plan.corridor import corridor_points
from weather.client import forecast as weather_forecast, value_at

LEVEL_NAMES = {
    Level.LOW: "low",
    Level.MODERATE: "moderate",
    Level.HIGH: "high",
    Level.SEVERE: "severe",
    Level.NO_TRAVEL: "no_travel",
}
FORECAST_HORIZON = timedelta(hours=48)
HEATMAP_HOURS = 48

METERS_PER_MILE = 1609.344
CACHE_TTL_S = 3600
CACHE_MAX_ENTRIES = 64
MAX_GEOMETRY_POINTS = 8000
CANDIDATE_LABELS = ("Fastest", "Shortest", "Alternate A", "Alternate B")

_cache = {}
_cache_lock = threading.Lock()


def _cache_key(points, preference):
    return (tuple((round(lat, 4), round(lon, 4)) for lat, lon in points), preference)


def cached_directions(points, *, preference, api_key, timeout=60.0):
    key = _cache_key(points, preference)
    now = time.monotonic()
    with _cache_lock:
        entry = _cache.get(key)
        if entry is not None and now - entry[0] < CACHE_TTL_S:
            return entry[1]
    route = ors_directions(points, preference=preference, api_key=api_key, timeout=timeout)
    with _cache_lock:
        _cache[key] = (time.monotonic(), route)
        while len(_cache) > CACHE_MAX_ENTRIES:
            _cache.pop(next(iter(_cache)))
    return route


def clear_cache():
    with _cache_lock:
        _cache.clear()


def _geometry(coords):
    coords = list(coords)
    n = len(coords)
    if n <= MAX_GEOMETRY_POINTS:
        picked = coords
    else:
        step = (n - 1) / (MAX_GEOMETRY_POINTS - 1)
        picked = [coords[round(i * step)] for i in range(MAX_GEOMETRY_POINTS)]
    return [[round(lon, 5), round(lat, 5)] for lat, lon in picked]


def _ceil_hour(dt):
    floor = dt.replace(minute=0, second=0, microsecond=0)
    return floor if floor == dt else floor + timedelta(hours=1)


def _heatmap(request, coords_list, forecast):
    grid = corridor_points(coords_list)
    start = _ceil_hour(request.departure.astimezone(timezone.utc))
    hours = [start + timedelta(hours=h) for h in range(HEATMAP_HOURS)]
    grid_series = (
        forecast(grid, request.departure, start + timedelta(hours=HEATMAP_HOURS)) if grid else []
    )
    points_out = []
    for (lat, lon), series in zip(grid, grid_series):
        levels, winds, rains, snows = [], [], [], []
        for hour in hours:
            wind, rain, snow = value_at(series, hour)
            overall = classify_components(wind, rain, snow, request.load_lb)["overall"]
            levels.append(int(overall))
            winds.append(round(wind, 1))
            rains.append(round(rain, 2))
            snows.append(round(snow, 2))
        points_out.append(
            {"lat": lat, "lon": lon, "levels": levels, "wind": winds, "rain": rains, "snow": snows}
        )
    return {"start": start.isoformat(), "hours": HEATMAP_HOURS, "points": points_out}


def plan_routes(request, api_key, directions=None, forecast=None):
    if directions is None:
        directions = cached_directions
    if forecast is None:
        forecast = weather_forecast
    fetch = lambda points, preference: directions(points, preference=preference, api_key=api_key)
    candidates = build_candidates(request.origin, request.destination, fetch)
    chosen = select_distinct(candidates, limit=3)

    departure_utc = request.departure.astimezone(timezone.utc)
    planned = []
    for index, route in enumerate(chosen, start=1):
        candidate_index = next(i for i, c in enumerate(candidates) if c is route)
        stops = schedule(route.duration_s)
        checkpoints = sample_checkpoints(
            list(route.coords),
            route.duration_s,
            request.departure,
            request.interval_miles,
            time_offset=lambda drive, stops=stops: elapsed_s(drive, stops),
        )
        planned.append((index, route, checkpoints, CANDIDATE_LABELS[candidate_index], stops))

    all_checkpoints = [cp for _, _, checkpoints, _, _ in planned for cp in checkpoints]
    points = [(cp.lat, cp.lon) for cp in all_checkpoints]
    end = max([request.departure + FORECAST_HORIZON] + [cp.eta for cp in all_checkpoints])
    series = forecast(points, request.departure, end)

    routes = []
    scores = []
    offset = 0
    for index, route, checkpoints, label, stops in planned:
        checkpoint_dicts = []
        scored = []
        for cp, cp_series in zip(checkpoints, series[offset : offset + len(checkpoints)]):
            wind, rain, snow = value_at(cp_series, cp.eta)
            levels = classify_components(wind, rain, snow, request.load_lb)
            checkpoint_dicts.append(
                {
                    "index": cp.index,
                    "lat": cp.lat,
                    "lon": cp.lon,
                    "mile": round(cp.mile, 2),
                    "eta": cp.eta.isoformat(),
                    "miles_covered": round(cp.miles_covered, 2),
                    "weather": {
                        "wind_mph": round(wind, 1),
                        "rain_in_hr": round(rain, 2),
                        "snow_in_hr": round(snow, 2),
                    },
                    "levels": {
                        "wind": LEVEL_NAMES[levels["wind"]],
                        "rain": LEVEL_NAMES[levels["rain"]],
                        "snow": LEVEL_NAMES[levels["snow"]],
                        "load_adjusted_wind": LEVEL_NAMES[levels["load_adjusted_wind"]],
                        "overall": LEVEL_NAMES[levels["overall"]],
                    },
                    "level": LEVEL_NAMES[levels["overall"]],
                }
            )
            scored.append(ScoredCheckpoint(level=int(levels["overall"]), miles_covered=cp.miles_covered))
        offset += len(checkpoints)
        score = score_route(f"route-{index}", scored, route.duration_s)
        scores.append(score)
        distance_miles = route.distance_m / METERS_PER_MILE
        elapsed = elapsed_s(route.duration_s, stops)
        stop_dicts = [
            {
                "kind": s.kind,
                "start": (departure_utc + timedelta(seconds=s.start_s)).isoformat(),
                "end": (departure_utc + timedelta(seconds=s.start_s + s.duration_s)).isoformat(),
                "mile": round(distance_miles * s.drive_s / route.duration_s, 1) if route.duration_s > 0 else 0.0,
            }
            for s in stops
        ]
        routes.append(
            {
                "id": f"route-{index}",
                "label": label,
                "distance_miles": round(distance_miles, 2),
                "duration_s": round(route.duration_s, 1),
                "elapsed_s": round(elapsed, 1),
                "arrival": (departure_utc + timedelta(seconds=elapsed)).isoformat(),
                "stops": stop_dicts,
                "checkpoints": checkpoint_dicts,
                "geometry": _geometry(route.coords),
                "score": {
                    "severe_miles": round(score.severe_miles, 2),
                    "high_miles": round(score.high_miles, 2),
                    "no_travel_miles": round(score.no_travel_miles, 2),
                    "avg_risk": round(score.avg_risk, 2),
                    "no_travel": score.no_travel,
                },
            }
        )

    labels = {route["id"]: route["label"] for route in routes}
    result = recommend(scores, labels)
    best = result["best"]
    return {
        "interval_miles": request.interval_miles,
        "routes": routes,
        "recommendation": {
            "route_id": best.route_id if best else None,
            "label": labels.get(best.route_id) if best else None,
            "do_not_drive": result["do_not_drive"],
            "reason": result["reason"],
        },
        "heatmap": _heatmap(request, [list(route.coords) for _, route, _, _, _ in planned], forecast),
    }
