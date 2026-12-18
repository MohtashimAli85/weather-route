from __future__ import annotations

from dataclasses import dataclass

LOW = 0
MODERATE = 1
HIGH = 2
SEVERE = 3
NO_TRAVEL = 4

_LEVELS = (LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL)


@dataclass
class ScoredCheckpoint:
    level: int
    miles_covered: float


@dataclass
class RouteScore:
    severe_miles: float
    high_miles: float
    no_travel_miles: float
    avg_risk: float
    duration_s: float
    total_miles: float
    no_travel: bool
    route_id: str


def score_route(route_id: str, checkpoints: list[ScoredCheckpoint], duration_s: float) -> RouteScore:
    """Score a route from its checkpoints; raises ValueError on empty input or zero miles."""
    if not checkpoints:
        raise ValueError("route has no checkpoints")
    for cp in checkpoints:
        if cp.level not in _LEVELS:
            raise ValueError(f"invalid risk level: {cp.level}")
        if cp.miles_covered < 0:
            raise ValueError(f"negative miles covered: {cp.miles_covered}")
    total = sum(cp.miles_covered for cp in checkpoints)
    if total <= 0:
        raise ValueError("route has zero total miles")

    def miles_at(level: int) -> float:
        return sum(cp.miles_covered for cp in checkpoints if cp.level == level)

    weighted = sum(cp.level * cp.miles_covered for cp in checkpoints)
    return RouteScore(
        severe_miles=miles_at(SEVERE),
        high_miles=miles_at(HIGH),
        no_travel_miles=miles_at(NO_TRAVEL),
        avg_risk=weighted / total,
        duration_s=duration_s,
        total_miles=total,
        no_travel=any(cp.level == NO_TRAVEL for cp in checkpoints),
        route_id=route_id,
    )


def _r(value: float) -> float:
    return round(value, 2)


def _sort_key(score: RouteScore) -> tuple:
    return (
        score.no_travel,
        _r(score.severe_miles),
        _r(score.high_miles),
        _r(score.avg_risk),
        _r(score.duration_s),
        score.route_id,
    )


def rank_routes(scores: list[RouteScore]) -> list[RouteScore]:
    """Return routes best first: travelable before no-travel, then fewest severe and high miles, lowest avg risk, shortest duration, route_id."""
    return sorted(scores, key=_sort_key)


def _fmt(value: float) -> str:
    rounded = _r(value)
    return f"{rounded:.1f}" if round(rounded, 1) == rounded else f"{rounded:.2f}"


def _fmt_duration(seconds: float) -> str:
    hours = int(seconds // 3600)
    minutes = int(round((seconds % 3600) / 60))
    if minutes == 60:
        hours += 1
        minutes = 0
    return f"{hours}h {minutes}m"


def _decide(best: RouteScore, runner: RouteScore) -> str:
    if best.no_travel != runner.no_travel:
        return "Runner-up crosses a no-travel checkpoint"
    if _r(best.severe_miles) != _r(runner.severe_miles):
        return f"Fewer severe miles ({_fmt(best.severe_miles)} vs {_fmt(runner.severe_miles)})"
    if _r(best.high_miles) != _r(runner.high_miles):
        return f"Fewer high-risk miles ({_fmt(best.high_miles)} vs {_fmt(runner.high_miles)})"
    if _r(best.avg_risk) != _r(runner.avg_risk):
        return f"Lower average risk ({_fmt(best.avg_risk)} vs {_fmt(runner.avg_risk)})"
    if _r(best.duration_s) != _r(runner.duration_s):
        return f"Shorter travel time ({_fmt_duration(best.duration_s)} vs {_fmt_duration(runner.duration_s)})"
    return "Tied on every criterion; route ID breaks the tie"


def recommend(scores: list[RouteScore]) -> dict:
    """Pick the best route and report whether every route crosses a no-travel checkpoint."""
    if not scores:
        return {"best": None, "do_not_drive": False, "reason": "No routes to compare"}
    ranked = rank_routes(scores)
    best = ranked[0]
    do_not_drive = all(s.no_travel for s in ranked)
    if do_not_drive:
        n = len(ranked)
        subject = "The only route crosses" if n == 1 else f"All {n} routes cross"
        reason = f"{subject} a no-travel checkpoint; delaying departure is recommended"
    elif len(ranked) == 1:
        reason = "Only one route; nothing to compare against"
    else:
        reason = _decide(best, ranked[1])
    return {"best": best, "do_not_drive": do_not_drive, "reason": reason}
