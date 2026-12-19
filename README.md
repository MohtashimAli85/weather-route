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

`backend/` is a Django 6 project with no database. Modules:

- `routing/client.py`: openrouteservice directions (60 s timeout), with `radiuses: -1` so waypoints snap to roads.
- `routing/candidates.py`: 4 candidates run in parallel, `select_distinct` keeps up to 3.
- `routing/geocode.py`: pelias search, US only.
- `weather/client.py`: Open-Meteo, hourly `wind_speed_10m` in mph, rain and snowfall in inches, 100 points per request.
- `plan/validation.py`: request validation.
- `plan/services.py`: in-memory route cache (1 h TTL, 64 entries per process); per-checkpoint risk, route scores, recommendation, 48 h corridor heatmap, route geometry.
- `plan/corridor.py`: heatmap grid, 30 mi radius, at most 150 points.
- `plan/views.py`: `POST /api/plan`.
- `plan/geocode_views.py`: `GET /api/geocode?q=`.
- `engine/` unchanged: `risk.py`, `sampling.py`, `ranking.py`.

`app/`, `components/` and `lib/` are the Next.js 16 frontend: trip form (place search, departure, load, interval), route cards with selection and a do-not-drive banner, a MapLibre map (keyless OpenFreeMap style) with route lines, checkpoints and a heatmap layer, plus a 48-hour slider and heatmap toggle. The map loads with `next/dynamic` `ssr: false`.

Each route card has a risk strip: a thin bar from start to destination coloured by checkpoint risk level, with break and rest markers. Hovering or focusing a stretch shows its miles, level, strongest weather factor and ETA; clicking it selects the route and moves the forecast slider to that hour (`lib/risk-strip.ts`, `components/risk-strip.tsx`).

Not done: no browser test yet, Vercel or Hugging Face deployment not done, weather risk uses sampled Open-Meteo data (no historical).

## Running locally

- Backend: `cd backend && python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`
- Set environment: `ORS_API_KEY` (from `.env.local`, never commit it), and `DJANGO_DEBUG=1` for local development (otherwise `DJANGO_SECRET_KEY` must be set).
- Start Django: `cd backend && DJANGO_DEBUG=1 .venv/bin/python manage.py runserver 127.0.0.1:8000`
- Frontend: `npm install`, then `npm run dev` (port 3000). Next rewrites `/api/*` to Django on 127.0.0.1:8000 in development. Open http://localhost:3000.

## Tests

- Frontend: `npm test` (vitest), `npx tsc --noEmit`, `npm run lint`, `npm run build`.
- Backend Django and routing/weather tests: `cd backend && DJANGO_DEBUG=1 .venv/bin/python manage.py test`
- Engine tests: `cd backend && .venv/bin/python -I -m pytest -q engine`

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
- Wind risk uses sustained wind (`wind_speed_10m`). Gusts are not used.
- Rain and snow are read at the forecast hour at or after the ETA, because Open-Meteo reports precipitation as sums over the preceding hour.
- Weather points are grouped to 2 decimal places (about 1 km) before requesting.
- Route geometry is capped at 1500 points per route for the payload.
- Route cache is per server process only; a cold request takes about 40 s locally and a warm one about 2.5 s.

## Deployment

The app is deployed as two Vercel projects, both built from this one repository:

1. API project: Root Directory `backend`. Environment variables:
   - `DJANGO_SECRET_KEY`: a long random string
   - `DJANGO_DEBUG`: `0`
   - `ALLOWED_HOSTS`: the API domain, e.g. `api-name.vercel.app`
   - `ORS_API_KEY`: your openrouteservice key
   - `CORS_ALLOWED_ORIGINS`: the web app's full origin, e.g. `https://web-name.vercel.app`, comma-separated if there are several
2. Web project: Root Directory `.` (the repository root). Environment variable:
   - `NEXT_PUBLIC_API_URL`: the API project's full origin, e.g. `https://api-name.vercel.app` (no trailing slash)

A plan request takes about 40 to 50 seconds, so the web app does not proxy it through its own server. `NEXT_PUBLIC_API_URL` points the browser straight at the API, and `CORS_ALLOWED_ORIGINS` lets only the web app's origin call it.

In local development, leave `NEXT_PUBLIC_API_URL` unset. Next rewrites `/api/*` to 127.0.0.1:8000.

## Rules for working in this repo

See `AGENTS.md` and `CLAUDE.md`. Short version: follow the ui-sdk docs in `node_modules/@ui-sdk/react/docs/llms.txt` before building UI, no code comments unless essential, no Claude attribution in commits.
