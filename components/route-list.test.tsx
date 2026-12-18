import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatEta } from "@/lib/geojson";
import type { PlannedRoute, Recommendation } from "@/lib/types";
import { RouteList } from "./route-list";

afterEach(cleanup);

function makeRoute(id: string, label: string): PlannedRoute {
  return {
    id,
    label,
    distance_miles: 12.34,
    duration_s: 3725,
    arrival: "2026-12-19T09:02:05Z",
    elapsed_s: 3725,
    stops: [],
    geometry: [],
    checkpoints: [],
    score: { severe_miles: 1.5, high_miles: 2.25, no_travel_miles: 0, avg_risk: 0.4567, no_travel: false },
  };
}

const routes = [makeRoute("route-a", "Fastest"), makeRoute("route-b", "Shortest")];

const recommended: Recommendation = { route_id: "route-a", label: "Fastest", do_not_drive: false, reason: "Lowest risk." };

describe("RouteList", () => {
  it("renders one radio per route named by its label", () => {
    render(<RouteList routes={routes} recommendation={recommended} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByRole("radiogroup", { name: "Routes" })).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.getByRole("radio", { name: "Fastest" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Shortest" })).toBeTruthy();
  });

  it("shows the recommendation banner and the recommended badge", () => {
    render(<RouteList routes={routes} recommendation={recommended} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByText("Recommended: Fastest")).toBeTruthy();
    expect(screen.getByText("Lowest risk.")).toBeTruthy();
    expect(screen.getByText("Recommended", { selector: "span" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the do-not-drive alert and no recommended badge", () => {
    const blocked: Recommendation = { route_id: "route-a", label: "Fastest", do_not_drive: true, reason: "" };
    render(<RouteList routes={routes} recommendation={blocked} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByRole("alert").textContent).toBe(
      "Do not drive: every route crosses a no-travel checkpoint. Delay departure.",
    );
    expect(screen.queryByText("Recommended", { selector: "span" })).toBeNull();
  });

  it("calls onSelect with the id of the clicked radio", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<RouteList routes={routes} recommendation={recommended} selectedId="route-a" onSelect={onSelect} />);

    await user.click(screen.getByRole("radio", { name: "Shortest" }));

    expect(onSelect).toHaveBeenCalledWith("route-b");
  });

  it("formats distance, duration, severe, high and average risk as text", () => {
    render(<RouteList routes={[makeRoute("route-a", "Fastest")]} recommendation={recommended} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByText("12.3 mi · 1h 2m driving")).toBeTruthy();
    expect(screen.getByText("Severe")).toBeTruthy();
    expect(screen.getByText("1.5 mi")).toBeTruthy();
    expect(screen.getByText("High")).toBeTruthy();
    expect(screen.getByText("2.3 mi")).toBeTruthy();
    expect(screen.getByText("Avg risk")).toBeTruthy();
    expect(screen.getByText("0.46")).toBeTruthy();
  });

  it("shows the arrival time without break totals when there are no stops", () => {
    const route = makeRoute("route-a", "Fastest");
    render(<RouteList routes={[route]} recommendation={recommended} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByText(`Arrives ${formatEta(route.arrival)}`)).toBeTruthy();
    expect(screen.queryByText(/incl\./)).toBeNull();
  });

  it("rounds the driving duration to the nearest minute", () => {
    render(<RouteList routes={[{ ...makeRoute("route-a", "Fastest"), duration_s: 66090 }]} recommendation={recommended} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByText(/12.3 mi · 18h 22m driving/)).toBeTruthy();
  });

  it("formats a 58260 second duration as 16h 11m", () => {
    render(<RouteList routes={[{ ...makeRoute("route-a", "Fastest"), duration_s: 58260 }]} recommendation={recommended} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByText(/12.3 mi · 16h 11m driving/)).toBeTruthy();
  });

  it("shows the total stop time when the route has stops", () => {
    const route: PlannedRoute = {
      ...makeRoute("route-a", "Fastest"),
      stops: [
        { kind: "rest", start: "2026-12-19T10:00:00Z", end: "2026-12-19T20:00:00Z", mile: 500 },
        { kind: "break", start: "2026-12-19T08:00:00Z", end: "2026-12-19T08:30:00Z", mile: 200 },
      ],
    };
    render(<RouteList routes={[route]} recommendation={recommended} selectedId="route-a" onSelect={vi.fn()} />);

    expect(screen.getByText(/driving/)).toBeTruthy();
    expect(screen.getByText(/Arrives/)).toBeTruthy();
    expect(screen.getByText(/incl\. 10h 30m/)).toBeTruthy();
  });
});
