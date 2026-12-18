import { describe, it, expect } from "vitest";
import type { Heatmap, HeatmapPoint } from "@/lib/types";
import { summarizeHour, formatHourSummary } from "@/lib/heatmap-summary";

const point = (levels: number[], wind: number[] = [], rain: number[] = [], snow: number[] = []): HeatmapPoint => ({
  lat: 40,
  lon: -100,
  levels,
  wind,
  rain,
  snow,
});

const heatmap = (points: HeatmapPoint[]): Heatmap => ({ start: "2026-12-19T08:00:00Z", hours: 2, points });

describe("summarizeHour", () => {
  it("returns zeros for an empty heatmap", () => {
    expect(summarizeHour(heatmap([]), 0)).toEqual({
      maxWindMph: 0,
      maxRainInHr: 0,
      maxSnowInHr: 0,
      counts: { low: 0, moderate: 0, high: 0, severe: 0, no_travel: 0 },
    });
  });

  it("counts levels and takes maxima for the given hour", () => {
    const hm = heatmap([
      point([0, 1], [10, 20], [0.1, 0.3], [0, 0.2]),
      point([0, 3], [25, 5], [0.5, 0], [0, 0]),
      point([4, 2], [1, 2], [0, 0], [0, 0]),
    ]);
    expect(summarizeHour(hm, 1)).toEqual({
      maxWindMph: 20,
      maxRainInHr: 0.3,
      maxSnowInHr: 0.2,
      counts: { low: 0, moderate: 1, high: 1, severe: 1, no_travel: 0 },
    });
    expect(summarizeHour(hm, 0).counts).toEqual({ low: 2, moderate: 0, high: 0, severe: 0, no_travel: 1 });
  });
});

describe("formatHourSummary", () => {
  const calm = { low: 3, moderate: 0, high: 0, severe: 0, no_travel: 0 };

  it("reports All Low when every point is low", () => {
    const text = formatHourSummary({ maxWindMph: 12.4, maxRainInHr: 0, maxSnowInHr: 0, counts: calm });
    expect(text).toBe("Max wind 12 mph · No rain or snow · All Low");
  });

  it("lists non-low levels from worst to least", () => {
    const text = formatHourSummary({
      maxWindMph: 30,
      maxRainInHr: 0,
      maxSnowInHr: 0,
      counts: { low: 2, moderate: 1, high: 0, severe: 1, no_travel: 0 },
    });
    expect(text).toBe("Max wind 30 mph · No rain or snow · 1 Severe, 1 Moderate");
  });

  it("shows rain and snow only when above zero", () => {
    const text = formatHourSummary({
      maxWindMph: 5,
      maxRainInHr: 0.5,
      maxSnowInHr: 0.25,
      counts: { low: 1, moderate: 1, high: 0, severe: 0, no_travel: 0 },
    });
    expect(text).toBe("Max wind 5 mph · Rain 0.50 in/h · Snow 0.25 in/h · 1 Moderate");
    expect(text).not.toContain("No rain or snow");
  });

  it("shows only rain when there is no snow", () => {
    const text = formatHourSummary({ maxWindMph: 0, maxRainInHr: 0.1, maxSnowInHr: 0, counts: calm });
    expect(text).toBe("Max wind 0 mph · Rain 0.10 in/h · All Low");
  });
});
