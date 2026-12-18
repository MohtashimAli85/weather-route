import { describe, it, expect } from "vitest";
import { RAIN_FULL, SNOW_FULL, WIND_FULL, intensity, opacityFor } from "@/lib/heatmap-intensity";

describe("intensity", () => {
  it.each([24.9, 25, 34.9, 35, 44.9, 45, 54.9, 55])("scales wind %s mph against the full scale", (wind) => {
    expect(intensity(wind, 0, 0)).toBe(wind / 55);
  });

  it.each([0.09, 0.1, 0.249, 0.25, 0.499, 0.5, 0.99, 1])("scales rain %s in/hr against the full scale", (rain) => {
    expect(intensity(0, rain, 0)).toBe(rain / 1.0);
  });

  it.each([0.49, 0.5, 0.99, 1, 1.99, 2, 2.99, 3])("scales snow %s in/hr against the full scale", (snow) => {
    expect(intensity(0, 0, snow)).toBe(snow / 3);
  });

  it("uses the strongest of wind, rain and snow", () => {
    expect(intensity(11, 0.5, 0)).toBe(0.5);
    expect(intensity(44, 0.2, 1.5)).toBe(44 / 55);
    expect(intensity(5, 0.1, 2.4)).toBe(2.4 / 3);
  });

  it("clamps values above the full scale to 1", () => {
    expect(intensity(80, 0, 0)).toBe(1);
    expect(intensity(0, 2, 0)).toBe(1);
    expect(intensity(0, 0, 9)).toBe(1);
  });

  it("gives 0 for non-finite inputs", () => {
    expect(intensity(NaN, NaN, NaN)).toBe(0);
    expect(intensity(Infinity, 0, 0)).toBe(0);
    expect(intensity(NaN, 0.5, 0)).toBe(0.5);
  });

  it("clamps negative inputs to 0", () => {
    expect(intensity(-10, -1, -2)).toBe(0);
  });

  it("exposes the full-scale constants", () => {
    expect(WIND_FULL).toBe(55);
    expect(RAIN_FULL).toBe(1);
    expect(SNOW_FULL).toBe(3);
  });
});

describe("opacityFor", () => {
  it("maps intensity 0 to 0.2 and intensity 1 to 0.9", () => {
    expect(opacityFor(0)).toBe(0.2);
    expect(opacityFor(1)).toBeCloseTo(0.9, 12);
  });
});
