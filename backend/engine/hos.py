import math
from collections.abc import Sequence
from dataclasses import dataclass

DRIVE_LIMIT_S = 11 * 3600
REST_S = 10 * 3600
BREAK_AFTER_S = 8 * 3600
BREAK_S = 30 * 60


@dataclass(frozen=True)
class Stop:
    kind: str
    drive_s: float
    start_s: float
    duration_s: float


def schedule(total_drive_s: float) -> list[Stop]:
    if not math.isfinite(total_drive_s) or total_drive_s < 0:
        raise ValueError(f"total_drive_s must be finite and non-negative, got {total_drive_s}")
    planned: list[tuple[str, float, float]] = []
    c = 0
    while True:
        brk = c * DRIVE_LIMIT_S + BREAK_AFTER_S
        rest = (c + 1) * DRIVE_LIMIT_S
        if brk >= total_drive_s:
            break
        planned.append(("break", brk, BREAK_S))
        if rest < total_drive_s:
            planned.append(("rest", rest, REST_S))
        c += 1

    stops = []
    added = 0.0
    for kind, drive_s, duration_s in planned:
        stops.append(Stop(kind, drive_s, drive_s + added, duration_s))
        added += duration_s
    return stops


def elapsed_s(drive_s: float, stops: Sequence[Stop]) -> float:
    return drive_s + sum(s.duration_s for s in stops if s.drive_s < drive_s)
