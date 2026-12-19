# Backend

This is the Django backend for the weather-route app. It takes a truck trip (origin, destination, departure time, load), asks openrouteservice for candidate routes, checks the weather along each route, and scores the routes for risk. It has no database.

## What the backend does

`POST /api/plan` returns up to 3 truck routes. Each route has checkpoints with weather and a risk level. The response also has a recommendation for the best route and a 48-hour risk grid (heatmap) around the corridor. `GET /api/geocode?q=...` searches for places in the US. Both endpoints call external APIs (openrouteservice and Open-Meteo) and keep only a short in-memory route cache.

## Folder map

| Path | Job |
| --- | --- |
| `engine/` | Risk levels, checkpoint sampling and route ranking. Pure Python, no Django, no network. Has its own tests. |
| `routing/` | Calls openrouteservice: directions (`client.py`), candidate route building and distinct-route selection (`candidates.py`), place search (`geocode.py`). |
| `weather/` | Calls Open-Meteo for hourly wind, rain and snow, and reads the value for a given hour (`client.py`). |
| `plan/` | The Django app for the API. Parses input (`validation.py`), runs the full pipeline (`services.py`), builds the heatmap grid (`corridor.py`), and holds the two views (`views.py`, `geocode_views.py`). |
| `weather_route/` | Django project: `settings.py` (env vars, apps), `urls.py` (routes), `wsgi.py` and `asgi.py`. |
| `manage.py` | Django command entry point. |
| `requirements.txt` | Python dependencies. |

Tests sit next to the code: `engine/test_*.py`, `routing/test_*.py`, `weather/test_client.py`, `plan/test_*.py`.

## Request flow for POST /api/plan

1. Entry point. `weather_route/urls.py` maps `api/plan` to `plan.views.plan_view`. `plan_view` (in `plan/views.py`) is `csrf_exempt` and `require_POST`. It parses the body as JSON.
2. Validation. `plan/validation.py` `parse_plan_request` turns the JSON into a `PlanRequest`. Rules:
   - `origin` and `destination`: strings `"lat,lon"` with exactly two numeric parts. Latitude must be between -90 and 90. Longitude must be between -180 and 180.
   - `departure`: ISO 8601 datetime with a timezone offset. A value without an offset is rejected.
   - `load_lb`: number (JSON number or numeric string), finite, greater than 0.
   - `interval_miles`: optional. Default `25`. Allowed values `10`, `25`, `50`.
   - Missing required fields, wrong types and bad formats raise `ValueError`. The view returns 400 with the message.
3. API key check. `plan_view` reads `settings.ORS_API_KEY` (from the `ORS_API_KEY` env var). If it is empty, the view returns 500.
4. Candidate routes. `plan/services.py` `plan_routes` calls `routing/candidates.py` `build_candidates`. It sends four directions requests at once through a `ThreadPoolExecutor` with 4 workers:
   - `Fastest`: origin to destination, preference `fastest`.
   - `Shortest`: origin to destination, preference `shortest`.
   - Two detours: origin, a waypoint, destination, preference `fastest`. The waypoints come from `detour_waypoints`. They are the midpoint of the straight line, moved sideways (perpendicular to the line) by `offset_ratio` = 0.2 times the straight-line distance, one to the left and one to the right. The first detour is `Alternate A`, the second is `Alternate B`.
   - Each request goes through `plan/services.py` `cached_directions`, which calls `routing/client.py` `directions` (`driving-hgv` endpoint, timeout 60 s).
   - Route cache: in-memory dict in `plan/services.py`. Key is the points rounded to 4 decimals plus the preference. Entries live `CACHE_TTL_S` = 3600 seconds. The cache holds at most `CACHE_MAX_ENTRIES` = 64 entries, and the oldest is dropped first. The cache is per process and is lost on restart.
5. Picking distinct routes. `routing/candidates.py` `select_distinct` goes through the candidates in order (Fastest first) and keeps at most 3 (`limit=3`). A candidate is dropped if it overlaps an already kept route too much. `overlap_share` samples up to 200 points of each route. A sampled point counts as shared if another route has a point within `threshold_miles` = 5 miles. A candidate is rejected if the overlap share is 0.8 or more in either direction (`max_overlap=0.8`).
6. Checkpoint sampling. For each chosen route, `engine/sampling.py` `sample_checkpoints` places checkpoints every `interval_miles` along the route, starting at mile 0. The last checkpoint is at the route end. A checkpoint is added at each interval mark only if it is at least 0.01 miles (`END_TOLERANCE_MILES`) before the end. Each checkpoint has `miles_covered`: half the distance to each neighbour, so the values add up to the route length.
7. ETA per checkpoint. `plan/services.py` builds the hours-of-service stops for each route with `engine/hos.py` `schedule` and passes `elapsed_s` to `sample_checkpoints` as `time_offset`. Inside `sample_checkpoints`, the ETA is `departure (in UTC) + time_offset(route duration * (mile / total miles))`. So ETAs include the breaks and rests. Driving time is split evenly by distance. The route duration comes from openrouteservice. See the Hours of service section.
8. Weather lookup. `plan/services.py` builds one list of all checkpoint points from all routes. `weather/client.py` `forecast` calls Open-Meteo:
   - Endpoint `https://api.open-meteo.com/v1/forecast`.
   - Hourly variables: `wind_speed_10m`, `rain`, `snowfall`.
   - Units: wind in mph, precipitation in inches, timezone UTC.
   - Date range: from the departure date to `end`. `end` is the later of departure + 48 hours and the last checkpoint ETA.
   - Points are de-duplicated by coordinates rounded to 2 decimals. They are split into chunks of `MAX_LOCATIONS_PER_REQUEST` = 100. Chunks run in parallel. Timeout 20 s per request.
   - `value_at` picks the hour for a checkpoint. It rounds the ETA up to the next whole UTC hour and takes the first forecast hour at or after it. Missing values (`None`) count as 0.
9. Risk per checkpoint. `plan/services.py` calls `engine/risk.py` `classify_components` with wind, rain, snow and load. It returns the level of each part and an overall level. The rules are in the Risk rules section below. Level names in the response: `low`, `moderate`, `high`, `severe`, `no_travel`.
10. Route scoring. For each route, `plan/services.py` builds `ScoredCheckpoint` objects (overall level and miles covered) and calls `engine/ranking.py` `score_route`. It gives severe miles, high miles, no-travel miles, average risk and the no-travel flag.
11. Recommendation. `engine/ranking.py` `recommend` ranks the routes and returns the best one, a `do_not_drive` flag and a reason text. See the Ranking section.
12. Labels. Each route gets a label from its candidate position: `Fastest` (candidate 0), `Shortest` (1), `Alternate A` (2), `Alternate B` (3). Route ids are `route-1`, `route-2`, `route-3` in the order they were chosen.
13. Heatmap grid. `plan/services.py` `_heatmap` calls `plan/corridor.py` `corridor_points` on the route vertices:
    - Each route is cut to at most 300 vertices (`ROUTE_SAMPLE`).
    - Grid is 30 miles around the routes (`RADIUS_MILES`). The grid step starts at 0.25 degrees and is multiplied by 1.5 until the grid has at most 150 cells (`MAX_POINTS`).
    - A grid point is kept if it is within 30 miles of a sampled vertex. Kept points are sorted and cut to 150.
    - Weather for the grid comes from the same `weather/client.py` `forecast`, for departure to departure-hour + 48 hours.
    - `start` is the departure rounded up to the next whole UTC hour. There are 48 hours (`HEATMAP_HOURS`) from `start`.
    - Each grid point holds 48 entries per list: `levels` (overall level number 0 to 4), `wind` (mph), `rain` (inches per hour), `snow` (inches per hour).
14. Response. `plan_view` returns the dict from `plan_routes` as JSON with status 200. See the Response shape section.

## Risk rules

Source: `engine/risk.py`. Each value is compared with the thresholds below. Level numbers: Low 0, Moderate 1, High 2, Severe 3, No travel 4.

| Level | Wind (mph) | Rain (in/hr) | Snow (in/hr) |
| --- | --- | --- | --- |
| Low | below 25 | below 0.10 | below 0.5 |
| Moderate | 25 to below 35 | 0.10 to below 0.25 | 0.5 to below 1.0 |
| High | 35 to below 45 | 0.25 to below 0.50 | 1.0 to below 2.0 |
| Severe | 45 to below 55 | 0.50 to 1.00 (inclusive) | 2.0 to 3.0 (inclusive) |
| No travel | 55 or more | above 1.00 | above 3.0 |

Load adjustments (`_load_adjusted_wind_level`). These only change the wind level:

| Wind (mph) | Load | Adjusted wind level |
| --- | --- | --- |
| 45 to below 55 | more than 30000 lb | at least No travel |
| 35 to below 45 | more than 40000 lb | at least Severe |

Overall level. `classify_components` takes the maximum of the load-adjusted wind level, the rain level and the snow level. Input values must not be negative or NaN. Otherwise `engine/risk.py` raises `ValueError`.

The response gives each part: `wind` (plain wind level), `rain`, `snow`, `load_adjusted_wind`, and `overall`. The checkpoint field `level` is the same as `levels.overall`.

## Hours of service

Source: `engine/hos.py`. Each route gets a schedule of required stops based on its driving time (`duration_s`):
- A 30 minute break after every 8 hours of driving.
- A 10 hour rest after every 11 hours of driving.

Stops only add time to the arrival. `duration_s` stays pure driving time, and ranking does not use stops.

Example: a 58260 s route (16h11m of driving) gets a break at 8 h of driving and a rest at 11 h of driving. The 30 minute break and 10 hour rest add 10h30m, so the truck arrives 26h41m after departure (`arrival` = departure + 96060 s).

## Ranking

Source: `engine/ranking.py`.

Per route, `score_route` computes:
- `severe_miles`: sum of `miles_covered` for checkpoints at level Severe.
- `high_miles`: same for High.
- `no_travel_miles`: same for No travel.
- `avg_risk`: sum of (level * miles covered) divided by total miles covered.
- `no_travel`: true if any checkpoint is No travel.

`rank_routes` sorts routes best first. The sort key, in order:
1. `no_travel` (routes without a no-travel checkpoint come first).
2. `severe_miles`, rounded to 2 decimals. Fewer is better.
3. `high_miles`, rounded to 2 decimals. Fewer is better.
4. `avg_risk`, rounded to 2 decimals. Lower is better.
5. `duration_s`, rounded to 2 decimals. Shorter is better.
6. `route_id`, as a tie breaker.

`recommend` takes the first route in that order as `best`.
- `do_not_drive` is true when every route has a no-travel checkpoint. In that case `reason` is `"The only route crosses a no-travel checkpoint; delaying departure is recommended"` (one route) or `"All N routes cross a no-travel checkpoint; delaying departure is recommended"`. The `best` route is still returned.
- With one route and no no-travel checkpoint, `reason` is `"Only one route; nothing to compare against"`.
- Otherwise `reason` has one part per other route. Parts are ordered by the criterion they use (no travel, severe miles, high miles, average risk, travel time, then ties), and routes that lose on the same criterion stay in ranked order. Each part compares the best route with that route on the first criterion where they differ, for example `"Fewer severe miles than Shortest (X vs Y)"`. Parts are joined with `" · "`. Route names come from the `labels` argument (route id to label, as in `plan/services.py`); a route without a label is shown by its id. Average risk is shown with 2 decimals and travel time as `"Hh Mm"`. If every criterion ties with a route, its part is `"Tied with <name> on every criterion; route ID breaks the tie"`.

For three routes where the best (Alternate A) wins on time over Alternate B and on average risk over Fastest, `reason` is `"Lower average risk than Fastest (0.00 vs 0.10) · Shorter travel time than Alternate B (18h 3m vs 18h 19m)"`.

`plan/services.py` sends `recommendation.route_id`, `label`, `do_not_drive` and `reason` to the response.

## Response shape

Trimmed example of a 200 response. Values are illustrative. Lists are cut with `...`.

```json
{
  "interval_miles": 25,
  "routes": [
    {
      "id": "route-1",
      "label": "Fastest",
      "distance_miles": 780.12,
      "duration_s": 31200.5,
      "elapsed_s": 31200.5,
      "arrival": "2026-12-18T23:40:20.500000+00:00",
      "stops": [],
      "checkpoints": [
        {
          "index": 0,
          "lat": 32.7767,
          "lon": -96.797,
          "mile": 0.0,
          "eta": "2026-12-18T15:00:00+00:00",
          "miles_covered": 12.5,
          "weather": {"wind_mph": 18.4, "rain_in_hr": 0.0, "snow_in_hr": 0.0},
          "levels": {"wind": "low", "rain": "low", "snow": "low", "load_adjusted_wind": "low", "overall": "low"},
          "level": "low"
        }
      ],
      "geometry": [[-96.797, 32.7767], ...],
      "score": {"severe_miles": 0.0, "high_miles": 12.5, "no_travel_miles": 0.0, "avg_risk": 0.42, "no_travel": false}
    }
  ],
  "recommendation": {"route_id": "route-1", "label": "Fastest", "do_not_drive": false, "reason": "Only one route; nothing to compare against"},
  "heatmap": {
    "start": "2026-12-18T15:00:00+00:00",
    "hours": 48,
    "points": [
      {"lat": 32.5, "lon": -96.75, "levels": [0, 0, ...], "wind": [18.4, ...], "rain": [0.0, ...], "snow": [0.0, ...]}
    ]
  }
}
```

Field meanings:
- `interval_miles`: checkpoint spacing used.
- `routes[]`: up to 3 chosen routes, in the order they were chosen (Fastest first when it is kept).
- `routes[].id`: `route-1`, `route-2`, `route-3`.
- `routes[].label`: `Fastest`, `Shortest`, `Alternate A` or `Alternate B`.
- `distance_miles`, `duration_s`: from openrouteservice, duration in seconds rounded to 1 decimal. `duration_s` is driving time only.
- `routes[].elapsed_s`: driving time plus hours-of-service stop time, in seconds, rounded to 1 decimal.
- `routes[].arrival`: UTC time the truck arrives (departure + `elapsed_s`).
- `routes[].stops[]`: required stops, in order. `kind` is `break` (30 min) or `rest` (10 h). `start` and `end` are UTC times. `mile` is the approximate position on the route, from the driving fraction.
- `routes[].geometry`: up to 1500 `[lon, lat]` pairs (GeoJSON order), 5 decimals.
- `checkpoints[].index`, `mile`: position along the route. `miles_covered`: length this checkpoint represents.
- `checkpoints[].eta`: UTC time the truck is expected to reach this point.
- `checkpoints[].weather`: hourly values used. `wind_mph`, `rain_in_hr`, `snow_in_hr`.
- `checkpoints[].levels`: risk level names per part. `level` repeats `levels.overall`.
- `score`: `severe_miles`, `high_miles`, `no_travel_miles`, `avg_risk` (0 to 4 weighted average), `no_travel` flag.
- `recommendation`: `route_id` and `label` of the best route (null only when there are no routes). `do_not_drive` and `reason` as described in Ranking.
- `heatmap.start`: first hour of the grid, UTC. `heatmap.hours`: 48.
- `heatmap.points[]`: `lat`, `lon`, and 48-entry lists `levels`, `wind`, `rain`, `snow` for each hour.

`GET /api/geocode?q=...` returns `{"results": [{"label": ..., "lat": ..., "lon": ...}]}`. Results come from `routing/geocode.py` `search`: up to 5 places, limited to the US.

## Errors

Status codes from `plan/views.py` and `plan/geocode_views.py`:

| Status | When |
| --- | --- |
| 400 | `/api/plan`: body is not valid JSON, body is not an object, or a field is missing or invalid (message from `validation.py`). `/api/geocode`: `q` is shorter than 3 characters after trimming. |
| 405 | Wrong HTTP method (`require_POST` on plan, `require_GET` on geocode). Comes from Django decorators. |
| 500 | `ORS_API_KEY` is empty. |
| 502 | openrouteservice or Open-Meteo failed: HTTP error, network error, timeout, or an unexpected response. The message comes from `RoutingError` or `WeatherError`. |

Not handled by the views: errors that are not `RoutingError` or `WeatherError`. For example, a route with zero length makes `sample_checkpoints` raise `ValueError`, which Django turns into a 500.

## Why a plan takes about 40 seconds

Measured times for Dallas to Denver, each call alone:
- openrouteservice `driving-hgv`, Fastest: 35.2 s.
- openrouteservice `driving-hgv`, detour (Alternate): 23.9 s.
- openrouteservice `driving-hgv`, Shortest: 6.3 s.
- Open-Meteo, 40 points for 48 hours: 1.5 s.

What happens:
- The four directions calls run in parallel (`build_candidates`). The total for this stage is about the slowest call, here the Fastest route at 35.2 s.
- The weather lookup for checkpoints (about 1.5 s) runs after the routes are known. The heatmap weather lookup (about 1.5 s) runs after that. Together that is about 3 s more.
- So the total is about the slowest openrouteservice call plus about 3 s. That matches the roughly 40 s seen.
- The bottleneck is the public HeiGIT openrouteservice `driving-hgv` service. Long truck routes are slow there. Open-Meteo is not the problem.
- Repeating the same request is fast (about 2.5 s) because the directions results are cached in memory (`plan/services.py`, 1 hour, 64 entries). The cache is per process and is lost on restart.

Options to speed it up. These are not decided:
- Self-host openrouteservice, so the routing calls do not go to the public service.
- Cache longer, or cache across restarts (for example in a database or file).
- Return the Fastest route first and send the alternates in a second response or request.
- Drop one or both detour candidates (`build_candidates`). This cuts the parallel calls, but the slowest call is still the Fastest route.

## Running and testing

Environment variables (read in `weather_route/settings.py`):
- `ORS_API_KEY`: openrouteservice key. Required for `/api/plan` and `/api/geocode`. Keep it out of git. Never commit `.env.local`.
- `DJANGO_SECRET_KEY`: required when `DJANGO_DEBUG` is not `1`. If it is missing in debug mode, a dev key is used.
- `DJANGO_DEBUG`: set to `1` to turn debug on.
- `ALLOWED_HOSTS`: comma-separated host names. Default `localhost,127.0.0.1`.

Run the server from the `backend` folder:

```
cd backend && DJANGO_DEBUG=1 .venv/bin/python manage.py runserver
```

Run the Django tests:

```
DJANGO_DEBUG=1 .venv/bin/python manage.py test
```

Run the engine tests (pure Python, no Django):

```
.venv/bin/python -I -m pytest -q engine
```

Where the tests live:
- `engine/test_risk.py`, `engine/test_sampling.py`, `engine/test_ranking.py`, `engine/test_hos.py`.
- `routing/test_client.py`, `routing/test_candidates.py`, `routing/test_geocode.py`.
- `weather/test_client.py`.
- `plan/test_validation.py`, `plan/test_corridor.py`, `plan/test_services.py`, `plan/test_views.py`, `plan/test_geocode_views.py`.
