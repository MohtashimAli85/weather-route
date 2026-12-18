import type { PlannedRoute, RouteStop } from "@/lib/types";

export type TruckStatus = "not_departed" | "en_route" | "resting" | "arrived";

export type TruckPosition = {
  lon: number;
  lat: number;
  mile: number;
  totalMiles: number;
  status: TruckStatus;
  stop: RouteStop | null;
  arrivalMs: number;
};

const EARTH_RADIUS_MILES = 3958.8;

function haversineMiles(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_MILES * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function hourTime(startIso: string, hour: number): number {
  return Date.parse(startIso) + hour * 3_600_000;
}

export function truckPosition(route: PlannedRoute, atMs: number): TruckPosition | null {
  if (route.checkpoints.length === 0 || route.geometry.length < 2) return null;

  const departureMs = Date.parse(route.checkpoints[0].eta);
  const arrivalMs = Date.parse(route.arrival);
  const durationMs = route.duration_s * 1000;

  let fraction = 0;
  let status: TruckStatus = "not_departed";
  let stop: RouteStop | null = null;

  if (atMs >= arrivalMs) {
    fraction = 1;
    status = "arrived";
  } else if (atMs >= departureMs) {
    let stoppedMs = 0;
    for (const s of route.stops) {
      const start = Date.parse(s.start);
      const end = Date.parse(s.end);
      stoppedMs += Math.max(0, Math.min(end, atMs) - Math.max(start, departureMs));
      if (atMs >= start && atMs < end) stop = s;
    }
    const driveMs = atMs - departureMs - stoppedMs;
    fraction = durationMs <= 0 ? 1 : Math.min(1, Math.max(0, driveMs / durationMs));
    status = stop ? "resting" : "en_route";
  }

  const mile = fraction * route.distance_miles;
  const base = { mile, totalMiles: route.distance_miles, status, stop, arrivalMs };
  const [lon, lat] = pointAlong(route.geometry, fraction);
  return { lon, lat, ...base };
}

export function pointAlong(geometry: [number, number][], fraction: number): [number, number] {
  if (geometry.length === 0) throw new RangeError("geometry must contain at least one point");
  if (geometry.length === 1) return [geometry[0][0], geometry[0][1]];

  const f = Math.min(1, Math.max(0, fraction));
  const cumulative = [0];
  for (let i = 1; i < geometry.length; i++) {
    cumulative.push(cumulative[i - 1] + haversineMiles(geometry[i - 1], geometry[i]));
  }
  const totalLength = cumulative[cumulative.length - 1];
  const target = f * totalLength;

  if (f <= 0 || totalLength === 0) return [geometry[0][0], geometry[0][1]];
  if (f >= 1) {
    const last = geometry[geometry.length - 1];
    return [last[0], last[1]];
  }

  let i = 1;
  while (i < geometry.length - 1 && cumulative[i] < target) i++;
  const segmentLength = cumulative[i] - cumulative[i - 1];
  const t = segmentLength === 0 ? 0 : (target - cumulative[i - 1]) / segmentLength;
  const [lon0, lat0] = geometry[i - 1];
  const [lon1, lat1] = geometry[i];
  return [lon0 + (lon1 - lon0) * t, lat0 + (lat1 - lat0) * t];
}
