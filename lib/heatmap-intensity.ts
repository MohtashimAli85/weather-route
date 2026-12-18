export const WIND_FULL = 55;
export const RAIN_FULL = 1.0;
export const SNOW_FULL = 3.0;

function ratio(value: number, full: number): number {
  return Number.isFinite(value) ? value / full : 0;
}

export function intensity(wind: number, rain: number, snow: number): number {
  const strongest = Math.max(ratio(wind, WIND_FULL), ratio(rain, RAIN_FULL), ratio(snow, SNOW_FULL));
  return Math.min(1, Math.max(0, strongest));
}

export function opacityFor(intensity: number): number {
  return 0.2 + 0.7 * intensity;
}
