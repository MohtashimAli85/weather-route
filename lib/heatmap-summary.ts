import type { Heatmap, LevelName } from "@/lib/types";
import { LEVEL_LABELS, LEVEL_ORDER } from "@/lib/risk";

export type HourSummary = { maxWindMph: number; maxRainInHr: number; maxSnowInHr: number; counts: Record<LevelName, number> };

export function summarizeHour(heatmap: Heatmap, hour: number): HourSummary {
  const counts = Object.fromEntries(LEVEL_ORDER.map((level) => [level, 0])) as Record<LevelName, number>;
  let maxWindMph = 0;
  let maxRainInHr = 0;
  let maxSnowInHr = 0;

  for (const point of heatmap.points) {
    const level = LEVEL_ORDER[point.levels[hour]];
    if (level !== undefined) counts[level] += 1;
    maxWindMph = Math.max(maxWindMph, point.wind[hour] ?? 0);
    maxRainInHr = Math.max(maxRainInHr, point.rain[hour] ?? 0);
    maxSnowInHr = Math.max(maxSnowInHr, point.snow[hour] ?? 0);
  }

  return { maxWindMph, maxRainInHr, maxSnowInHr, counts };
}

export function formatHourSummary(s: HourSummary): string {
  const parts = [`Max wind ${Math.round(s.maxWindMph)} mph`];
  if (s.maxRainInHr > 0) parts.push(`Rain ${s.maxRainInHr.toFixed(2)} in/h`);
  if (s.maxSnowInHr > 0) parts.push(`Snow ${s.maxSnowInHr.toFixed(2)} in/h`);
  if (s.maxRainInHr === 0 && s.maxSnowInHr === 0) parts.push("No rain or snow");

  const total = LEVEL_ORDER.reduce((sum, level) => sum + s.counts[level], 0);
  if (s.counts.low === total) {
    parts.push("All Low");
  } else {
    const nonLow = [...LEVEL_ORDER]
      .reverse()
      .filter((level) => level !== "low" && s.counts[level] > 0)
      .map((level) => `${s.counts[level]} ${LEVEL_LABELS[level]}`);
    parts.push(nonLow.join(", "));
  }

  return parts.join(" · ");
}
