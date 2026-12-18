export type LevelName = "low" | "moderate" | "high" | "severe" | "no_travel";

export type Interval = 10 | 25 | 50;

export type Weather = { wind_mph: number; rain_in_hr: number; snow_in_hr: number };

export type Checkpoint = {
  index: number;
  lat: number;
  lon: number;
  mile: number;
  eta: string;
  miles_covered: number;
  weather: Weather;
  levels: { wind: LevelName; rain: LevelName; snow: LevelName; load_adjusted_wind: LevelName; overall: LevelName };
  level: LevelName;
};

export type RouteScore = { severe_miles: number; high_miles: number; no_travel_miles: number; avg_risk: number; no_travel: boolean };

export type RouteStop = { kind: "break" | "rest"; start: string; end: string; mile: number };

export type PlannedRoute = {
  id: string;
  label: string;
  distance_miles: number;
  duration_s: number;
  arrival: string;
  elapsed_s: number;
  stops: RouteStop[];
  geometry: [number, number][];
  checkpoints: Checkpoint[];
  score: RouteScore;
};

export type Recommendation = { route_id: string | null; label: string | null; do_not_drive: boolean; reason: string };

export type HeatmapPoint = { lat: number; lon: number; levels: number[]; wind: number[]; rain: number[]; snow: number[] };

export type Heatmap = { start: string; hours: number; points: HeatmapPoint[] };

export type PlanResponse = {
  interval_miles: Interval;
  routes: PlannedRoute[];
  recommendation: Recommendation;
  heatmap: Heatmap;
};

export type PlanRequest = {
  origin: string;
  destination: string;
  departure: string;
  load_lb: number;
  interval_miles: Interval;
};

export type Place = { label: string; lat: number; lon: number };
