# Weather-Aware Truck Routing

A web app that helps a truck driver pick the safest of three routes using weather along the way, load weight and travel time.

Stack: Next.js (React 19, ui-sdk, Tailwind) for the frontend, Django for the API, MapLibre GL for the map. Both deploy to one Vercel project.

## What it must do

Input: origin, destination, departure date/time, load weight (lb).

1. Generate 3 route options with a routing API.
2. Place checkpoints every 10, 25 or 50 miles (user choice, default 25) and compute the truck's ETA at each.
3. Fetch the forecast for each checkpoint at its ETA and classify risk.
4. Recommend the best route.
5. Show every route, checkpoint, risk level, ETA and summary on a map.
6. Show a weather heatmap along the trip corridor with a 0 to 48 hour forecast slider.

Grading: 40% route, weather, risk and recommendation logic. 40% UI, map and heatmap smoothness and performance. 15% code quality. 5% docs and a 5 to 10 minute walkthrough. Correctness and clarity beat extra features.

## Risk rules

Lower bound inclusive, upper bound exclusive (25 mph is Moderate, 0.25 in/hr rain is High).

| Condition | Low | Moderate | High | Severe | No Travel |
| --- | --- | --- | --- | --- | --- |
| Wind (mph) | <25 | 25-34 | 35-44 | 45-54 | >=55 |
| Rain (in/hr) | <0.10 | 0.10-0.25 | 0.25-0.50 | 0.50-1.00 | >1.00 |
| Snow (in/hr) | <0.5 | 0.5-1.0 | 1.0-2.0 | 2.0-3.0 | >3.0 |

Load rules (strictly greater than): wind >=55 is No Travel for any load; wind 45-54 with load >30,000 lb is No Travel; wind 35-44 with load >40,000 lb is Severe.

A checkpoint's level is the worst of wind (after load rules), rain and snow.

## Recommendation order

Routes crossing a No Travel checkpoint rank below all others. Then: fewest Severe miles, fewest High miles, lowest mile-weighted average risk, shortest travel time. If every route crosses No Travel, the app flags "do not drive" and suggests delaying departure.

## What exists

`backend/engine/` is pure Python with no dependencies and 118 passing tests:

- `risk.py`: `classify` and `classify_components` (Level enum LOW..NO_TRAVEL).
- `sampling.py`: `sample_checkpoints` places checkpoints along a polyline with ETA (constant speed over the route) and `miles_covered` per checkpoint (half interval either side, sums to the route length).
- `ranking.py`: `score_route`, `rank_routes`, `recommend` (returns best, do_not_drive and a plain-English reason).

Run tests: `cd backend && python3 -m venv .venv && .venv/bin/pip install pytest && .venv/bin/python -I -m pytest -q engine`

Not built yet: Django project and endpoint, routing client, geocoding client, weather client, the map UI, deployment.

## External APIs

- Routing and geocoding: openrouteservice on HeiGIT. The old host `api.openrouteservice.org` returns 410. Use:
  - Directions: `POST https://api.heigit.org/openrouteservice/v2/directions/driving-hgv/geojson`
  - Geocoding: `GET https://api.heigit.org/pelias/v1/search?text=...&boundary.country=US`
  - Auth: `Authorization: <key>` header. Key in `ORS_API_KEY` (see `.env.example`, real value in `.env.local`, never committed).
- Weather: Open-Meteo, no key. Request hourly wind speed (mph), rain and snowfall, for many coordinates in one call, 48 hours.

### Getting 3 routes

ORS's built-in `alternative_routes` is capped at 100 km, so it fails on real trucking trips. Instead build candidates ourselves with the `driving-hgv` profile:

- `preference: fastest` and `preference: shortest`
- detours with a forced waypoint on each side of the midpoint, perpendicular to the straight line

Drop near-duplicates by geometry overlap and keep the 3 most distinct. Verified on Dallas to Denver: 784 mi / 16.0 h (fastest), 775 mi / 18.1 h (shortest), 884 mi / 17.0 h (via Wichita).

## Design decisions

- Truck (HGV) profile, not car. Speeds and durations come from the profile.
- Checkpoint ETA assumes constant speed along the route. Real trucks slow in snow and cities; this is a stated simplification.
- No Travel counts as level 4 in the average-risk calculation.
- Fetch all 48 forecast hours once, then let the slider switch between them client-side with no network call while dragging.
- MapLibre GL (WebGL) for a smooth heatmap and slider.
- No database. Each request calls routing and weather, computes, returns.

## Deployment

Vercel Hobby plan, no card needed: Next.js frontend plus Django as a Python serverless function in the same project. Free functions have a time limit, so measure a full request. Backup if too slow: Hugging Face Space running Django in Docker.

## Rules for working in this repo

See `AGENTS.md` and `CLAUDE.md`. Short version: follow the ui-sdk docs in `node_modules/@ui-sdk/react/docs/llms.txt` before building UI, no code comments unless essential, no Claude attribution in commits.
