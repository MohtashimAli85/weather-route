import type { Heatmap, LevelName, PlannedRoute } from "@/lib/types";
import { intensity } from "@/lib/heatmap-intensity";
import { pointAlong } from "@/lib/truck";

export type Position = [number, number];

export type Feature<P> = {
  type: "Feature";
  geometry: { type: "LineString"; coordinates: Position[] } | { type: "Point"; coordinates: Position };
  properties: P;
};

export type FeatureCollection<P> = { type: "FeatureCollection"; features: Feature<P>[] };

export type RouteProps = {
  routeId: string;
  label: string;
  recommended: boolean;
  selected: boolean;
  distanceMiles: number;
  durationS: number;
};

export function routeLines(
  routes: PlannedRoute[],
  selectedId: string | null,
  recommendedId: string | null,
): FeatureCollection<RouteProps> {
  return {
    type: "FeatureCollection",
    features: routes.map((route) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: route.geometry },
      properties: {
        routeId: route.id,
        label: route.label,
        recommended: route.id === recommendedId,
        selected: route.id === selectedId,
        distanceMiles: route.distance_miles,
        durationS: route.duration_s,
      },
    })),
  };
}

export type CheckpointProps = {
  routeId: string;
  label: string;
  index: number;
  level: LevelName;
  eta: string;
  mile: number;
  windMph: number;
  rainInHr: number;
  snowInHr: number;
};

export function checkpointPoints(routes: PlannedRoute[]): FeatureCollection<CheckpointProps> {
  return {
    type: "FeatureCollection",
    features: routes.flatMap((route) =>
      route.checkpoints.map((cp) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [cp.lon, cp.lat] as Position },
        properties: {
          routeId: route.id,
          label: route.label,
          index: cp.index,
          level: cp.level,
          eta: cp.eta,
          mile: cp.mile,
          windMph: cp.weather.wind_mph,
          rainInHr: cp.weather.rain_in_hr,
          snowInHr: cp.weather.snow_in_hr,
        },
      })),
    ),
  };
}

export type StopProps = {
  routeId: string;
  kind: "break" | "rest";
  label: string;
  start: string;
  end: string;
  mile: number;
};

export function stopPoints(route: PlannedRoute | null): FeatureCollection<StopProps> {
  if (!route || route.stops.length === 0 || route.geometry.length < 2) {
    return { type: "FeatureCollection", features: [] };
  }
  return {
    type: "FeatureCollection",
    features: route.stops.map((stop) => ({
      type: "Feature" as const,
      geometry: {
        type: "Point" as const,
        coordinates: pointAlong(route.geometry, route.distance_miles > 0 ? stop.mile / route.distance_miles : 0),
      },
      properties: {
        routeId: route.id,
        kind: stop.kind,
        label: stop.kind === "rest" ? "10 h rest" : "30 min break",
        start: stop.start,
        end: stop.end,
        mile: stop.mile,
      },
    })),
  };
}

export type HeatmapProps = Record<string, number>;

export function heatmapPoints(heatmap: Heatmap): FeatureCollection<HeatmapProps> {
  return {
    type: "FeatureCollection",
    features: heatmap.points.map((point) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [point.lon, point.lat] },
      properties: Object.fromEntries([
        ...point.levels.map((level, hour) => [`h${hour}`, level]),
        ...point.wind.map((wind, hour) => [`w${hour}`, wind]),
        ...point.wind.map((wind, hour) => [`i${hour}`, Math.round(intensity(wind, point.rain[hour], point.snow[hour]) * 1000) / 1000]),
      ]),
    })),
  };
}

function assertHour(hour: number): void {
  if (!Number.isInteger(hour) || hour < 0 || hour > 47) {
    throw new RangeError(`hour must be an integer between 0 and 47, got ${hour}`);
  }
}

export function heatmapLevelExpression(hour: number): unknown {
  assertHour(hour);
  return ["get", `h${hour}`];
}

export function heatmapWindExpression(hour: number): unknown {
  assertHour(hour);
  return ["get", `w${hour}`];
}

export function heatmapIntensityExpression(hour: number): unknown {
  assertHour(hour);
  return ["get", `i${hour}`];
}

export function formatEta(iso: string): string {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}
