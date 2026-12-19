import { describe, it, expect } from "vitest";
import { riskStrip, jumpHour, worstFactor } from "@/lib/risk-strip";
import type { Checkpoint, LevelName, PlannedRoute } from "@/lib/types";

const ALL_LOW = { wind: "low", rain: "low", snow: "low", load_adjusted_wind: "low", overall: "low" } as const;

function checkpoint(overrides: Partial<Checkpoint> = {}): Checkpoint {
  return {
    index: 0,
    lat: 0,
    lon: 0,
    mile: 0,
    eta: "2026-12-19T10:00:00Z",
    miles_covered: 10,
    weather: { wind_mph: 0, rain_in_hr: 0, snow_in_hr: 0 },
    levels: { ...ALL_LOW },
    level: "low",
    ...overrides,
  };
}

function withLevel(level: LevelName, overrides: Partial<Checkpoint> = {}): Checkpoint {
  return checkpoint({ level, levels: { ...ALL_LOW, overall: level }, ...overrides });
}

function route(checkpoints: Checkpoint[], overrides: Partial<PlannedRoute> = {}): PlannedRoute {
  return {
    id: "r",
    label: "Route",
    distance_miles: 800,
    duration_s: 0,
    arrival: "2026-12-20T10:00:00Z",
    elapsed_s: 0,
    stops: [],
    geometry: [],
    checkpoints,
    score: { severe_miles: 0, high_miles: 0, no_travel_miles: 0, avg_risk: 0, no_travel: false },
    ...overrides,
  };
}

describe("riskStrip", () => {
  it("makes widths sum to 1 with cumulative starts for uneven miles", () => {
    const cps = [
      checkpoint({ mile: 0, miles_covered: 25.33, level: "low" }),
      checkpoint({ mile: 25.33, miles_covered: 24.99, level: "moderate" }),
      checkpoint({ mile: 50.32, miles_covered: 10.01, level: "high" }),
      checkpoint({ mile: 60.33, miles_covered: 3.7, level: "severe" }),
    ];
    const { segments } = riskStrip(route(cps));
    expect(segments).toHaveLength(4);
    const sum = segments.reduce((acc, s) => acc + s.width, 0);
    expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
    let expectedStart = 0;
    for (const s of segments) {
      expect(Math.abs(s.start - expectedStart)).toBeLessThan(1e-9);
      expectedStart += s.width;
    }
    expect(segments[0].width).toBeCloseTo(25.33 / 64.03, 9);
  });

  it("merges neighbouring checkpoints with the same level", () => {
    const cps = [
      withLevel("low", { mile: 0, eta: "2026-12-19T10:00:00Z" }),
      withLevel("low", { mile: 100, eta: "2026-12-19T11:00:00Z" }),
      withLevel("severe", { mile: 200, eta: "2026-12-19T12:00:00Z" }),
      withLevel("severe", { mile: 300, eta: "2026-12-19T13:00:00Z" }),
      withLevel("low", { mile: 400, eta: "2026-12-19T14:00:00Z" }),
    ];
    const { segments } = riskStrip(route(cps));
    expect(segments.map((s) => s.level)).toEqual(["low", "severe", "low"]);
    expect(segments[0]).toMatchObject({ firstMile: 0, lastMile: 100, firstEta: "2026-12-19T10:00:00Z", lastEta: "2026-12-19T11:00:00Z" });
    expect(segments[1]).toMatchObject({ firstMile: 200, lastMile: 300, firstEta: "2026-12-19T12:00:00Z", lastEta: "2026-12-19T13:00:00Z" });
    expect(segments[2]).toMatchObject({ firstMile: 400, lastMile: 400, firstEta: "2026-12-19T14:00:00Z", lastEta: "2026-12-19T14:00:00Z" });
    expect(segments[1].start).toBeCloseTo(0.4, 9);
    expect(segments[1].width).toBeCloseTo(0.4, 9);
  });

  it("returns one full-width segment for a single checkpoint", () => {
    const { segments } = riskStrip(route([withLevel("high")]));
    expect(segments).toHaveLength(1);
    expect(segments[0].start).toBe(0);
    expect(segments[0].width).toBe(1);
  });

  it("returns no segments for an empty route", () => {
    expect(riskStrip(route([])).segments).toEqual([]);
  });

  it("places stops at mile over distance and keeps the kind", () => {
    const { stops } = riskStrip(
      route([withLevel("low")], {
        distance_miles: 800,
        stops: [
          { kind: "break", start: "", end: "", mile: 200 },
          { kind: "rest", start: "", end: "", mile: 600 },
        ],
      }),
    );
    expect(stops).toEqual([
      { fraction: 0.25, kind: "break" },
      { fraction: 0.75, kind: "rest" },
    ]);
  });

  it("uses equal widths when total miles is zero", () => {
    const { segments } = riskStrip(
      route([withLevel("low", { miles_covered: 0 }), withLevel("high", { miles_covered: 0 })]),
    );
    expect(segments.map((s) => s.width)).toEqual([0.5, 0.5]);
    expect(segments[1].start).toBe(0.5);
  });
});

describe("worstFactor", () => {
  it("picks rain when rain level beats wind", () => {
    const cp = checkpoint({
      weather: { wind_mph: 20, rain_in_hr: 0.5, snow_in_hr: 0 },
      levels: { wind: "low", rain: "severe", snow: "low", load_adjusted_wind: "moderate", overall: "severe" },
    });
    expect(worstFactor(cp)).toEqual({ kind: "rain", value: 0.5 });
  });

  it("picks snow when snow is the worst", () => {
    const cp = checkpoint({
      weather: { wind_mph: 5, rain_in_hr: 0, snow_in_hr: 1.2 },
      levels: { wind: "low", rain: "moderate", snow: "high", load_adjusted_wind: "low", overall: "high" },
    });
    expect(worstFactor(cp)).toEqual({ kind: "snow", value: 1.2 });
  });

  it("goes to wind on ties", () => {
    const cp = checkpoint({
      weather: { wind_mph: 30, rain_in_hr: 0.2, snow_in_hr: 0.3 },
      levels: { wind: "high", rain: "high", snow: "high", load_adjusted_wind: "high", overall: "high" },
    });
    expect(worstFactor(cp)).toEqual({ kind: "wind", value: 30 });
  });

  it("uses load adjusted wind rather than raw wind", () => {
    const cp = checkpoint({
      weather: { wind_mph: 40, rain_in_hr: 0.4, snow_in_hr: 0 },
      levels: { wind: "severe", rain: "high", snow: "low", load_adjusted_wind: "moderate", overall: "severe" },
    });
    expect(worstFactor(cp)).toEqual({ kind: "rain", value: 0.4 });
  });
});

describe("jumpHour", () => {
  const start = "2026-12-19T10:00:00Z";

  it("returns 0 when eta is before start", () => {
    expect(jumpHour("2026-12-19T09:00:00Z", start)).toBe(0);
  });

  it("rounds 90 minutes up to 2", () => {
    expect(jumpHour("2026-12-19T11:30:00Z", start)).toBe(2);
  });

  it("returns exactly 3 hours as 3", () => {
    expect(jumpHour("2026-12-19T13:00:00Z", start)).toBe(3);
  });

  it("caps at 47 hours", () => {
    expect(jumpHour("2026-12-21T22:00:00Z", start)).toBe(47);
  });

  it("returns exactly 47 hours as 47", () => {
    expect(jumpHour("2026-12-21T09:00:00Z", start)).toBe(47);
  });
});
