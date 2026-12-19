import { levelIndex } from "@/lib/risk";
import type { Checkpoint, LevelName, PlannedRoute } from "@/lib/types";

export type RiskFactor = { kind: "wind" | "rain" | "snow"; value: number };

export type RiskSegment = {
  start: number;
  width: number;
  level: LevelName;
  firstMile: number;
  lastMile: number;
  firstEta: string;
  lastEta: string;
  factor: RiskFactor;
};

export type StopMarker = { fraction: number; kind: "break" | "rest" };

export type RiskStrip = { segments: RiskSegment[]; stops: StopMarker[] };

const MAX_JUMP_HOURS = 47;

export function worstFactor(checkpoint: Checkpoint): RiskFactor {
  const candidates: { kind: RiskFactor["kind"]; level: LevelName; value: number }[] = [
    { kind: "wind", level: checkpoint.levels.load_adjusted_wind, value: checkpoint.weather.wind_mph },
    { kind: "rain", level: checkpoint.levels.rain, value: checkpoint.weather.rain_in_hr },
    { kind: "snow", level: checkpoint.levels.snow, value: checkpoint.weather.snow_in_hr },
  ];
  let worst = candidates[0];
  for (const candidate of candidates.slice(1)) {
    if (levelIndex(candidate.level) > levelIndex(worst.level)) worst = candidate;
  }
  return { kind: worst.kind, value: worst.value };
}

export function riskStrip(route: PlannedRoute): RiskStrip {
  const distance = route.distance_miles;
  const stops: StopMarker[] = route.stops.map((stop) => ({
    fraction: distance <= 0 ? 0 : Math.min(1, Math.max(0, stop.mile / distance)),
    kind: stop.kind,
  }));

  const checkpoints = route.checkpoints;
  if (checkpoints.length === 0) return { segments: [], stops };

  const total = checkpoints.reduce((sum, cp) => sum + cp.miles_covered, 0);
  const widthOf = (cp: Checkpoint) => (total <= 0 ? 1 / checkpoints.length : cp.miles_covered / total);

  const segments: RiskSegment[] = [];
  let current: RiskSegment | null = null;
  let start = 0;
  for (const cp of checkpoints) {
    const width = widthOf(cp);
    if (current && current.level === cp.level) {
      current.width += width;
      current.lastMile = cp.mile;
      current.lastEta = cp.eta;
    } else {
      current = {
        start,
        width,
        level: cp.level,
        firstMile: cp.mile,
        lastMile: cp.mile,
        firstEta: cp.eta,
        lastEta: cp.eta,
        factor: worstFactor(cp),
      };
      segments.push(current);
    }
    start += width;
  }

  return { segments, stops };
}

export function jumpHour(etaIso: string, startIso: string): number {
  const hours = Math.ceil((Date.parse(etaIso) - Date.parse(startIso)) / 3_600_000);
  if (Number.isNaN(hours)) return 0;
  return Math.min(MAX_JUMP_HOURS, Math.max(0, hours));
}
