import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toast } from "@ui-sdk/react/toast";
import { ApiError, fetchPlan } from "@/lib/api";
import { formatEta } from "@/lib/geojson";
import type { PlanResponse } from "@/lib/types";
import Home from "./page";

const { PLAN } = vi.hoisted(() => ({
  PLAN: {
    interval_miles: 25,
    routes: [
      {
        id: "route-1",
        label: "Fastest",
        distance_miles: 100,
        duration_s: 7200,
        arrival: "2026-12-20T16:00:00+00:00",
        elapsed_s: 7200,
        stops: [],
        geometry: [],
        checkpoints: [],
        score: { severe_miles: 0, high_miles: 0, no_travel_miles: 0, avg_risk: 0, no_travel: false },
      },
    ],
    recommendation: { route_id: "route-1", label: "Fastest", do_not_drive: false, reason: "Only one route" },
    heatmap: { start: "2026-12-20T14:00:00+00:00", hours: 48, points: [] },
  } as PlanResponse,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("next/dynamic", () => ({
  default: () => function MapStub() {
    return <div>map</div>;
  },
}));

vi.mock("@/components/trip-form", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/components/trip-form")>();
  return {
    TripForm: (props: ComponentProps<typeof actual.TripForm>) => (
      <>
        <actual.TripForm {...props} />
        <button
          type="button"
          onClick={() =>
            props.onSubmit({
              origin: "Dallas, TX",
              destination: "Houston, TX",
              departure: "2026-12-20T14:00",
              load_lb: 40000,
              interval_miles: 25,
            })
          }
        >
          Submit stub
        </button>
      </>
    ),
  };
});

vi.mock("@/lib/api", () => ({
  ApiError: class ApiError extends Error {},
  fetchPlan: vi.fn(async (): Promise<PlanResponse> => PLAN),
}));

afterEach(() => {
  cleanup();
  toast.dismiss();
  vi.mocked(fetchPlan).mockClear();
});

describe("Home", () => {
  it("renders the heading", () => {
    render(<Home />);

    expect(screen.getByRole("heading", { name: "Weather-aware truck routing" })).toBeTruthy();
  });

  it("renders the subtitle and the risk legend", () => {
    render(<Home />);

    expect(screen.getByText("Pick the safest of three truck routes by weather, load and travel time.")).toBeTruthy();
    expect(screen.getByText("Risk level")).toBeTruthy();
    expect(screen.getByText("Selected route")).toBeTruthy();
    expect(screen.getByText("No travel")).toBeTruthy();
    expect(screen.getByText("Truck")).toBeTruthy();
    expect(screen.getByText("Truck resting")).toBeTruthy();
    expect(screen.getByText("Break / rest stop")).toBeTruthy();
  });

  it("shows the empty state before a plan exists", () => {
    render(<Home />);

    expect(screen.getByText("Enter an origin, destination and departure to see route options.")).toBeTruthy();
  });

  it("renders the map stub", () => {
    render(<Home />);

    expect(screen.getByText("map")).toBeTruthy();
  });

  it("disables the Plan trip button until a trip is complete", () => {
    render(<Home />);

    expect(screen.getByRole("button", { name: "Plan trip" }).getAttribute("aria-disabled")).toBe("true");
  });

  it("shows the busy overlay only while a plan is loading", async () => {
    let resolvePlan: (value: PlanResponse) => void = () => {};
    vi.mocked(fetchPlan).mockImplementationOnce(
      () =>
        new Promise<PlanResponse>((resolve) => {
          resolvePlan = resolve;
        }),
    );
    render(<Home />);

    expect(screen.queryByRole("status")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Submit stub" }));

    expect(await screen.findByText("Finding truck routes…", { selector: "p" })).toBeTruthy();
    expect(screen.queryByText("Enter an origin, destination and departure to see route options.")).toBeNull();

    resolvePlan(PLAN);

    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(screen.queryByText("Finding truck routes…")).toBeNull();
  });

  it("advances the busy steps every 8 seconds and holds the last step", async () => {
    vi.useFakeTimers();
    let resolvePlan: (value: PlanResponse) => void = () => {};
    vi.mocked(fetchPlan).mockImplementationOnce(
      () =>
        new Promise<PlanResponse>((resolve) => {
          resolvePlan = resolve;
        }),
    );
    try {
      render(<Home />);

      fireEvent.click(screen.getByRole("button", { name: "Submit stub" }));
      expect(screen.getByText("Finding truck routes…", { selector: "p" })).toBeTruthy();

      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(screen.getByText("Checking weather along each route…", { selector: "p" })).toBeTruthy();
      expect(screen.getByRole("status").querySelectorAll("li")).toHaveLength(4);

      act(() => {
        vi.advanceTimersByTime(8000 * 5);
      });
      expect(screen.getByText("Building the weather grid…", { selector: "p" })).toBeTruthy();

      await act(async () => {
        resolvePlan(PLAN);
      });
      expect(screen.queryByRole("status")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the hour summary and the truck position for the selected route", async () => {
    const withTruck = {
      ...PLAN,
      routes: [
        {
          ...PLAN.routes[0],
          geometry: [
            [-96.8, 32.8],
            [-95.4, 29.8],
          ],
          checkpoints: [
            {
              index: 0,
              lat: 32.8,
              lon: -96.8,
              mile: 0,
              eta: "2026-12-20T14:00:00+00:00",
              miles_covered: 0,
              weather: { wind_mph: 0, rain_in_hr: 0, snow_in_hr: 0 },
              levels: { wind: "low", rain: "low", snow: "low", load_adjusted_wind: "low", overall: "low" },
              level: "low",
            },
          ],
        },
      ],
    } as unknown as PlanResponse;
    vi.mocked(fetchPlan).mockImplementationOnce(async () => withTruck);
    render(<Home />);

    fireEvent.click(screen.getByRole("button", { name: "Submit stub" }));

    expect(await screen.findByText("Max wind 0 mph · No rain or snow · All Low")).toBeTruthy();
    expect(screen.getByText(`Fastest: Truck at mile 0 of 100 · arrives ${formatEta(PLAN.routes[0].arrival)}`)).toBeTruthy();
  });

  it("shows a failed plan as a toast instead of a banner", async () => {
    vi.mocked(fetchPlan).mockImplementationOnce(async () => {
      throw new ApiError("Origin not found", 400);
    });
    render(<Home />);

    fireEvent.click(screen.getByRole("button", { name: "Submit stub" }));

    expect(await screen.findByText("Origin not found")).toBeTruthy();
    expect(document.querySelector("p[role='alert']")).toBeNull();
  });
});
