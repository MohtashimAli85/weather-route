from dataclasses import replace

from engine.sampling import haversine_miles
from routing.client import Route

RETURN_MILES = 0.2
MAX_SPUR_MILES = 25.0


def _distance(coords, a, b):
    (lat1, lon1), (lat2, lon2) = coords[a], coords[b]
    return haversine_miles(lat1, lon1, lat2, lon2)


def _length(coords, a, b):
    return sum(_distance(coords, k - 1, k) for k in range(a + 1, b + 1))


def _find_spur_end(coords, i):
    walked = 0.0
    far = False
    for j in range(i + 1, len(coords)):
        walked += _distance(coords, j - 1, j)
        if walked > MAX_SPUR_MILES:
            break
        back = _distance(coords, i, j)
        if j >= i + 2 and far and back <= RETURN_MILES and len(coords) - (j - i) >= 2:
            return j
        far = far or back > RETURN_MILES
    return None


def _cut(coords, step, i, j):
    s, e = step.start, step.end
    if s >= i and e <= j:
        return None
    if e <= i:
        return step
    offset = j - i
    if s >= j:
        return replace(step, start=s - offset, end=e - offset)
    total = _length(coords, s, e)
    removed = _length(coords, max(s, i), min(e, j)) / total if total else 0.0
    return replace(
        step,
        start=s if s <= i else i,
        end=e - offset if e > j else i,
        distance_m=(1 - removed) * step.distance_m,
        duration_s=(1 - removed) * step.duration_s,
    )


def trim_spurs(route: Route) -> Route:
    if not route.steps:
        return route

    coords = list(route.coords)
    steps = list(route.steps)
    trimmed = False
    changed = True

    while changed:
        changed = False
        i = 0
        while i < len(coords):
            j = _find_spur_end(coords, i)
            if j is None:
                i += 1
                continue

            kept = []
            for step in steps:
                cut = _cut(coords, step, i, j)
                if cut is not None:
                    kept.append(cut)
            steps = kept
            coords = coords[: i + 1] + coords[j + 1 :]
            trimmed = True
            changed = True

    if not trimmed:
        return route
    return Route(
        coords=tuple(coords),
        distance_m=sum(step.distance_m for step in steps),
        duration_s=sum(step.duration_s for step in steps),
        steps=tuple(steps),
    )
