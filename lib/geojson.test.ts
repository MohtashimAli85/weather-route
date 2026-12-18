import { describe, it, expect } from "vitest";
import type { Heatmap, PlannedRoute } from "@/lib/types";
import { routeLines, checkpointPoints, stopPoints, heatmapPoints, heatmapLevelExpression, heatmapWindExpression, heatmapIntensityExpression, formatEta } from "@/lib/geojson";
import { intensity } from "@/lib/heatmap-intensity";

const checkpoint = (index: number, lat: number, lon: number) => ({
  index,
  lat,
  lon,
  mile: index * 10,
  eta: "2026-12-19T08:00:00Z",
  miles_covered: index * 10,
  weather: { wind_mph: 12, rain_in_hr: 0.1, snow_in_hr: 0 },
  levels: { wind: "low" as const, rain: "low" as const, snow: "low" as const, load_adjusted_wind: "low" as const, overall: "moderate" as const },
  level: "moderate" as const,
});

const route = (id: string, checkpoints = [checkpoint(0, 40, -100), checkpoint(1, 41, -101)]): PlannedRoute => ({
  id,
  label: `Label ${id}`,
  distance_miles: 120,
  duration_s: 7200,
  arrival: "2026-12-19T10:00:00Z",
  elapsed_s: 7200,
  stops: [],
  geometry: [
    [-100, 40],
    [-101, 41],
  ],
  checkpoints,
  score: { severe_miles: 0, high_miles: 0, no_travel_miles: 0, avg_risk: 0, no_travel: false },
});

describe("routeLines", () => {
  it("marks selected and recommended routes and passes coordinates through", () => {
    const fc = routeLines([route("a"), route("b")], "a", "b");
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].properties).toMatchObject({ routeId: "a", label: "Label a", selected: true, recommended: false, distanceMiles: 120, durationS: 7200 });
    expect(fc.features[1].properties).toMatchObject({ routeId: "b", selected: false, recommended: true });
    expect(fc.features[0].geometry).toEqual({ type: "LineString", coordinates: [[-100, 40], [-101, 41]] });
  });

  it("marks nothing when ids are null", () => {
    const fc = routeLines([route("a")], null, null);
    expect(fc.features[0].properties).toMatchObject({ selected: false, recommended: false });
  });
});

describe("checkpointPoints", () => {
  it("returns one point per checkpoint across routes in [lon, lat] order", () => {
    const fc = checkpointPoints([route("a"), route("b", [checkpoint(0, 50, -120)])]);
    expect(fc.features).toHaveLength(3);
    expect(fc.features[0].geometry).toEqual({ type: "Point", coordinates: [-100, 40] });
    expect(fc.features[2].geometry).toEqual({ type: "Point", coordinates: [-120, 50] });
    expect(fc.features[2].properties).toMatchObject({ routeId: "b", label: "Label b", index: 0, level: "moderate", windMph: 12, rainInHr: 0.1, snowInHr: 0 });
  });
});

describe("stopPoints", () => {
  const stopRoute = (): PlannedRoute => ({
    ...route("a"),
    stops: [
      { kind: "break", start: "2026-12-19T09:00:00Z", end: "2026-12-19T09:30:00Z", mile: 30 },
      { kind: "rest", start: "2026-12-19T12:00:00Z", end: "2026-12-20T02:00:00Z", mile: 60 },
    ],
  });

  it("returns an empty collection for a null route or a route without stops", () => {
    expect(stopPoints(null)).toEqual({ type: "FeatureCollection", features: [] });
    expect(stopPoints(route("a"))).toEqual({ type: "FeatureCollection", features: [] });
  });

  it("returns one point per stop placed on the route line with kind and label", () => {
    const fc = stopPoints(stopRoute());
    expect(fc.features).toHaveLength(2);
    expect(fc.features[0].properties).toEqual({
      routeId: "a",
      kind: "break",
      label: "30 min break",
      start: "2026-12-19T09:00:00Z",
      end: "2026-12-19T09:30:00Z",
      mile: 30,
    });
    expect(fc.features[1].properties).toMatchObject({ kind: "rest", label: "10 h rest", mile: 60 });
    const [breakLon, breakLat] = fc.features[0].geometry.coordinates;
    expect(breakLon).toBeCloseTo(-100.25, 6);
    expect(breakLat).toBeCloseTo(40.25, 6);
    const [restLon, restLat] = fc.features[1].geometry.coordinates;
    expect(restLon).toBeCloseTo(-100.5, 6);
    expect(restLat).toBeCloseTo(40.5, 6);
  });
});

describe("heatmapPoints", () => {
  it("maps each hour to a numeric h<hour> property and uses [lon, lat] coordinates", () => {
    const levels = Array.from({ length: 48 }, (_, hour) => hour / 10);
    const heatmap: Heatmap = {
      start: "2026-12-19T08:00:00Z",
      hours: 48,
      points: [{ lat: 40, lon: -100, levels, wind: [], rain: [], snow: [] }],
    };
    const fc = heatmapPoints(heatmap);
    expect(fc.features[0].geometry).toEqual({ type: "Point", coordinates: [-100, 40] });
    expect(fc.features[0].properties.h0).toBe(levels[0]);
    expect(fc.features[0].properties.h5).toBe(levels[5]);
    expect(fc.features[0].properties.h47).toBe(levels[47]);
    expect(Object.keys(fc.features[0].properties)).toHaveLength(48);
    expect(fc.features[0].properties).not.toHaveProperty("levels");
  });

  it("adds a w<hour> wind property for every hour", () => {
    const wind = Array.from({ length: 48 }, (_, hour) => hour + 1);
    const heatmap: Heatmap = {
      start: "2026-12-19T08:00:00Z",
      hours: 48,
      points: [{ lat: 40, lon: -100, levels: Array(48).fill(0), wind, rain: [], snow: [] }],
    };
    const props = heatmapPoints(heatmap).features[0].properties;
    expect(props.w0).toBe(wind[0]);
    expect(props.w47).toBe(wind[47]);
    expect(Object.keys(props)).toHaveLength(144);
  });

  it("adds an i<hour> intensity property equal to intensity() of that hour's inputs", () => {
    const heatmap: Heatmap = {
      start: "2026-12-19T08:00:00Z",
      hours: 48,
      points: [
        {
          lat: 40,
          lon: -100,
          levels: Array(48).fill(0),
          wind: Array.from({ length: 48 }, (_, hour) => (hour === 0 ? 11 : 27.5)),
          rain: Array.from({ length: 48 }, (_, hour) => (hour === 47 ? 0.5 : 0)),
          snow: Array(48).fill(0),
        },
      ],
    };
    const props = heatmapPoints(heatmap).features[0].properties;
    expect(props.i0).toBe(intensity(11, 0, 0));
    expect(props.i0).toBe(0.2);
    expect(props.i47).toBe(0.5);
    expect(props.i5).toBe(0.5);
  });

  it("rounds intensity to 3 decimals", () => {
    const heatmap: Heatmap = {
      start: "2026-12-19T08:00:00Z",
      hours: 48,
      points: [{ lat: 40, lon: -100, levels: Array(48).fill(0), wind: [1], rain: [0], snow: [0] }],
    };
    expect(heatmapPoints(heatmap).features[0].properties.i0).toBe(0.018);
  });
});

describe("heatmapLevelExpression", () => {
  it("returns a get-expression for the hour property", () => {
    expect(heatmapLevelExpression(5)).toEqual(["get", "h5"]);
  });

  it("throws RangeError outside 0..47", () => {
    expect(() => heatmapLevelExpression(48)).toThrow(RangeError);
    expect(() => heatmapLevelExpression(-1)).toThrow(RangeError);
    expect(() => heatmapLevelExpression(1.5)).toThrow(RangeError);
  });
});

describe("heatmapWindExpression", () => {
  it("returns a get-expression for the wind property", () => {
    expect(heatmapWindExpression(3)).toEqual(["get", "w3"]);
  });

  it("throws RangeError outside 0..47", () => {
    expect(() => heatmapWindExpression(48)).toThrow(RangeError);
    expect(() => heatmapWindExpression(-1)).toThrow(RangeError);
    expect(() => heatmapWindExpression(1.5)).toThrow(RangeError);
  });
});

describe("heatmapIntensityExpression", () => {
  it("returns a get-expression for the intensity property", () => {
    expect(heatmapIntensityExpression(3)).toEqual(["get", "i3"]);
  });

  it("throws RangeError outside 0..47", () => {
    expect(() => heatmapIntensityExpression(48)).toThrow(RangeError);
    expect(() => heatmapIntensityExpression(-1)).toThrow(RangeError);
    expect(() => heatmapIntensityExpression(1.5)).toThrow(RangeError);
  });
});

describe("formatEta", () => {
  it("returns a non-empty time string", () => {
    const result = formatEta("2026-12-19T08:00:00Z");
    expect(result.length).toBeGreaterThan(0);
    expect(result).toContain(":");
  });
});
