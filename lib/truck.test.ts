import { describe, it, expect } from "vitest";
import type { Checkpoint, PlannedRoute } from "@/lib/types";
import { hourTime, pointAlong, truckPosition } from "@/lib/truck";

const DEPARTURE = "2026-12-19T08:00:00Z";
const departureMs = Date.parse(DEPARTURE);
const HOUR = 3_600_000;
const iso = (ms: number) => new Date(ms).toISOString();

const checkpoint = (index: number): Checkpoint => ({
  index,
  lat: 0,
  lon: 0,
  mile: 0,
  eta: DEPARTURE,
  miles_covered: 0,
  weather: { wind_mph: 0, rain_in_hr: 0, snow_in_hr: 0 },
  levels: { wind: "low", rain: "low", snow: "low", load_adjusted_wind: "low", overall: "low" },
  level: "low",
});

const makeRoute = (overrides: Partial<PlannedRoute> = {}): PlannedRoute => ({
  id: "r",
  label: "Route",
  distance_miles: 0,
  duration_s: 7200,
  arrival: iso(departureMs + 7200_000),
  elapsed_s: 7200,
  stops: [],
  geometry: [
    [-100, 40],
    [-100, 41],
    [-100, 42],
  ],
  checkpoints: [checkpoint(0)],
  score: { severe_miles: 0, high_miles: 0, no_travel_miles: 0, avg_risk: 0, no_travel: false },
  ...overrides,
});

describe("hourTime", () => {
  it("adds whole hours in milliseconds", () => {
    expect(hourTime(DEPARTURE, 0)).toBe(departureMs);
    expect(hourTime(DEPARTURE, 3)).toBe(departureMs + 3 * HOUR);
  });
});

describe("truckPosition", () => {
  it("returns the start point as not_departed before departure", () => {
    const route = makeRoute({ distance_miles: 100 });
    const pos = truckPosition(route, departureMs - 60_000);
    expect(pos).toMatchObject({ lon: -100, lat: 40, mile: 0, totalMiles: 100, status: "not_departed", stop: null });
  });

  it("returns the last point as arrived after arrival", () => {
    const route = makeRoute({ distance_miles: 100 });
    const pos = truckPosition(route, departureMs + 3 * HOUR);
    expect(pos).toMatchObject({ lon: -100, lat: 42, mile: 100, totalMiles: 100, status: "arrived" });
  });

  it("places the truck at the middle vertex halfway along an equal-length line", () => {
    const route = makeRoute({ distance_miles: 100 });
    const pos = truckPosition(route, departureMs + HOUR);
    expect(pos).not.toBeNull();
    expect(pos!.lon).toBeCloseTo(-100, 6);
    expect(pos!.lat).toBeCloseTo(41, 6);
    expect(pos!.mile).toBeCloseTo(50, 6);
    expect(pos!.status).toBe("en_route");
  });

  it("returns null without checkpoints or with fewer than two geometry points", () => {
    expect(truckPosition(makeRoute({ checkpoints: [] }), departureMs)).toBeNull();
    expect(truckPosition(makeRoute({ geometry: [[-100, 40]] }), departureMs)).toBeNull();
  });

  it("uses the arrival from the route, not departure plus driving time", () => {
    const route = makeRoute({ distance_miles: 100, arrival: iso(departureMs + 4 * HOUR), elapsed_s: 14400 });
    const driving = truckPosition(route, departureMs + 3 * HOUR);
    expect(driving).toMatchObject({ status: "en_route", mile: 100, arrivalMs: departureMs + 4 * HOUR });
    expect(truckPosition(route, departureMs + 4 * HOUR)).toMatchObject({ status: "arrived" });
  });

  it("reports resting during a stop and freezes the position at the stop's drive point", () => {
    const stop = { kind: "break" as const, start: iso(departureMs + HOUR), end: iso(departureMs + HOUR + 30 * 60_000), mile: 50 };
    const route = makeRoute({ distance_miles: 100, stops: [stop], arrival: iso(departureMs + 2.5 * HOUR), elapsed_s: 9000 });

    const during = truckPosition(route, departureMs + HOUR + 15 * 60_000);
    expect(during).toMatchObject({ status: "resting", stop, mile: 50 });
    expect(during!.lat).toBeCloseTo(41, 6);

    const later = truckPosition(route, departureMs + HOUR + 25 * 60_000);
    expect(later).toMatchObject({ status: "resting", stop, mile: 50 });
    expect(later!.lat).toBeCloseTo(41, 6);
  });

  it("treats the stop end as the moment driving resumes", () => {
    const stop = { kind: "break" as const, start: iso(departureMs + HOUR), end: iso(departureMs + HOUR + 30 * 60_000), mile: 50 };
    const route = makeRoute({ distance_miles: 100, stops: [stop], arrival: iso(departureMs + 2.5 * HOUR), elapsed_s: 9000 });
    expect(truckPosition(route, departureMs + HOUR + 30 * 60_000)).toMatchObject({ status: "en_route", stop: null });
  });

  it("accounts for stop time in the mile after the stop", () => {
    const stop = { kind: "break" as const, start: iso(departureMs + HOUR), end: iso(departureMs + HOUR + 30 * 60_000), mile: 50 };
    const route = makeRoute({ distance_miles: 100, stops: [stop], arrival: iso(departureMs + 2.5 * HOUR), elapsed_s: 9000 });
    const pos = truckPosition(route, departureMs + 1.75 * HOUR);
    expect(pos!.status).toBe("en_route");
    expect(pos!.mile).toBeCloseTo(62.5, 6);
  });
});

describe("pointAlong", () => {
  const line: [number, number][] = [
    [-100, 40],
    [-100, 41],
    [-100, 42],
  ];

  it("returns the first point at fraction 0 and the last at fraction 1", () => {
    expect(pointAlong(line, 0)).toEqual([-100, 40]);
    expect(pointAlong(line, 1)).toEqual([-100, 42]);
  });

  it("returns the middle vertex at fraction 0.5 on equal-length segments", () => {
    const [lon, lat] = pointAlong(line, 0.5);
    expect(lon).toBeCloseTo(-100, 6);
    expect(lat).toBeCloseTo(41, 6);
  });

  it("interpolates within a segment", () => {
    const [lon, lat] = pointAlong(line, 0.25);
    expect(lon).toBeCloseTo(-100, 6);
    expect(lat).toBeCloseTo(40.5, 6);
  });

  it("clamps the fraction to [0, 1]", () => {
    expect(pointAlong(line, -1)).toEqual([-100, 40]);
    expect(pointAlong(line, 2)).toEqual([-100, 42]);
  });

  it("returns the single point for a one-point geometry", () => {
    expect(pointAlong([[-100, 40]], 0.5)).toEqual([-100, 40]);
  });

  it("throws RangeError for an empty geometry", () => {
    expect(() => pointAlong([], 0.5)).toThrow(RangeError);
  });
});
