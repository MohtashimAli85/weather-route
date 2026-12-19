import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatEta } from "@/lib/geojson";
import { riskStrip, type RiskSegment } from "@/lib/risk-strip";
import type { Checkpoint, LevelName, PlannedRoute } from "@/lib/types";
import { RiskStrip, segmentLabel } from "./risk-strip";

afterEach(cleanup);

function makeCheckpoint(index: number, mile: number, eta: string, level: LevelName, milesCovered: number, windMph = 10): Checkpoint {
  return {
    index,
    lat: 0,
    lon: 0,
    mile,
    eta,
    miles_covered: milesCovered,
    weather: { wind_mph: windMph, rain_in_hr: 0, snow_in_hr: 0 },
    levels: { wind: level, rain: "low", snow: "low", load_adjusted_wind: level, overall: level },
    level,
  };
}

const ETAS = ["2026-12-19T15:00:00Z", "2026-12-19T16:00:00Z", "2026-12-19T17:10:00Z", "2026-12-19T18:00:00Z"];

function makeRoute(checkpoints: Checkpoint[], overrides: Partial<PlannedRoute> = {}): PlannedRoute {
  return {
    id: "route-a",
    label: "Fastest",
    distance_miles: 400,
    duration_s: 21600,
    arrival: "2026-12-19T21:00:00Z",
    elapsed_s: 21600,
    stops: [],
    geometry: [],
    checkpoints,
    score: { severe_miles: 25, high_miles: 0, no_travel_miles: 0, avg_risk: 0.5, no_travel: false },
    ...overrides,
  };
}

const severeRoute = makeRoute([
  makeCheckpoint(0, 50, ETAS[0], "low", 50),
  makeCheckpoint(1, 100, ETAS[1], "low", 50),
  makeCheckpoint(2, 125, ETAS[2], "severe", 25, 47),
  makeCheckpoint(3, 200, ETAS[3], "low", 75),
]);

describe("RiskStrip", () => {
  it("renders one button per segment named by its label", () => {
    render(<RiskStrip route={severeRoute} onJump={vi.fn()} />);

    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(screen.getByRole("button", { name: `Mile 50–100 · Low · wind 10 mph · ${formatEta(ETAS[0])}–${formatEta(ETAS[1])}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Mile 125 · Severe · wind 47 mph · ${formatEta(ETAS[2])}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Mile 200 · Low · wind 10 mph · ${formatEta(ETAS[3])}` })).toBeTruthy();
  });

  it("calls onJump once with the route id and the segment's first ETA when a segment is clicked", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn();
    render(<RiskStrip route={severeRoute} onJump={onJump} />);

    await user.click(screen.getByRole("button", { name: segmentLabel(riskStrip(severeRoute).segments[1]) }));

    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledWith("route-a", ETAS[2]);
  });

  it("calls onJump once when Enter is pressed on a focused segment", async () => {
    const user = userEvent.setup();
    const onJump = vi.fn();
    render(<RiskStrip route={severeRoute} onJump={onJump} />);

    screen.getByRole("button", { name: segmentLabel(riskStrip(severeRoute).segments[1]) }).focus();
    await user.keyboard("{Enter}");

    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump).toHaveBeenCalledWith("route-a", ETAS[2]);
  });

  it("renders nothing when the route has no checkpoints", () => {
    const { container } = render(<RiskStrip route={makeRoute([])} onJump={vi.fn()} />);

    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(container.innerHTML).toBe("");
  });

  it("renders stop markers at their fraction of the route distance with their kind", () => {
    const route = makeRoute(severeRoute.checkpoints, {
      stops: [
        { kind: "rest", start: "2026-12-19T16:00:00Z", end: "2026-12-19T17:00:00Z", mile: 100 },
        { kind: "break", start: "2026-12-19T18:00:00Z", end: "2026-12-19T18:30:00Z", mile: 300 },
      ],
    });
    const { container } = render(<RiskStrip route={route} onJump={vi.fn()} />);

    const rest = container.querySelector('[data-kind="rest"]') as HTMLElement;
    const brk = container.querySelector('[data-kind="break"]') as HTMLElement;
    expect(container.querySelectorAll("[data-kind]")).toHaveLength(2);
    expect(rest.style.left).toBe("25%");
    expect(brk.style.left).toBe("75%");
    expect(rest.getAttribute("aria-hidden")).toBe("true");
  });

  it("formats segment labels for single-mile, same-ETA, rain and snow segments", () => {
    const base: RiskSegment = {
      start: 0,
      width: 1,
      level: "moderate",
      firstMile: 50,
      lastMile: 50,
      firstEta: ETAS[0],
      lastEta: ETAS[0],
      factor: { kind: "wind", value: 20.4 },
    };

    expect(segmentLabel(base)).toBe(`Mile 50 · Moderate · wind 20 mph · ${formatEta(ETAS[0])}`);
    expect(segmentLabel({ ...base, lastMile: 50.4 })).toBe(`Mile 50 · Moderate · wind 20 mph · ${formatEta(ETAS[0])}`);
    expect(segmentLabel({ ...base, lastMile: 120, lastEta: ETAS[1], factor: { kind: "rain", value: 0.3 } })).toBe(
      `Mile 50–120 · Moderate · rain 0.30 in/hr · ${formatEta(ETAS[0])}–${formatEta(ETAS[1])}`,
    );
    expect(segmentLabel({ ...base, factor: { kind: "snow", value: 1.5 }, level: "high" })).toBe(
      `Mile 50 · High · snow 1.5 in/hr · ${formatEta(ETAS[0])}`,
    );
  });
});
