import { expect, it } from "vitest";
import type { Place } from "@/lib/types";

it("has a label on a place", () => {
  const place: Place = { label: "Denver", lat: 39.74, lon: -104.99 };
  expect(place.label).toBe("Denver");
});
