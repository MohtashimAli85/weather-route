import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TripForm } from "@/components/trip-form";
import type { Place } from "@/lib/types";

const { subscribe, notify } = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    notify: () => listeners.forEach((listener) => listener()),
  };
});

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          subscribe,
          () => window.location.search,
          () => "",
        ),
      ),
  };
});

vi.mock("@/lib/api", () => ({
  searchPlaces: vi.fn(async () => []),
}));

vi.mock("@/components/place-field", () => ({
  PlaceField: ({ label, onChange }: { label: string; onChange: (place: Place | null) => void }) => (
    <button
      type="button"
      onClick={() =>
        onChange(
          label === "Origin"
            ? { label: "Dallas, TX", lat: 32.78, lon: -96.8 }
            : { label: "Denver, CO", lat: 39.74, lon: -104.99 },
        )
      }
    >
      {label === "Origin" ? "pick origin" : "pick destination"}
    </button>
  ),
}));

const DATE = "2026-12-18";
const TIME_DIGITS = "0900";
const DEPARTURE = "2026-12-18T09:00";
const NOW = new Date(2026, 11, 18, 8, 0);

let replaceSpy: ReturnType<typeof vi.spyOn> | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.history.replaceState(null, "", "/");
  const original = window.history.replaceState.bind(window.history);
  replaceSpy = vi.spyOn(window.history, "replaceState").mockImplementation((state, unused, url) => {
    original(state, unused, url);
    notify();
  });
});

afterEach(() => {
  cleanup();
  replaceSpy?.mockRestore();
  vi.useRealTimers();
});

async function setDate(user: ReturnType<typeof userEvent.setup>, date = DATE) {
  await user.type(screen.getByRole("textbox", { name: "Departure date" }), `${date}{Enter}`);
}

async function setTime(user: ReturnType<typeof userEvent.setup>, digits = TIME_DIGITS) {
  await user.type(screen.getByRole("spinbutton", { name: "hour" }), digits);
}

const planButton = () => screen.getByRole("button", { name: /Plan trip|Planning route…/ }) as HTMLButtonElement;

const isDisabled = (button: HTMLButtonElement) =>
  button.disabled || button.getAttribute("aria-disabled") === "true";

async function completeTrip(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "pick origin" }));
  await user.click(screen.getByRole("button", { name: "pick destination" }));
}

describe("TripForm", () => {
  it("keeps Plan trip disabled until origin, destination and departure are set", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy={false} onSubmit={() => {}} />);
    const button = planButton();
    expect(isDisabled(button)).toBe(true);

    await completeTrip(user);
    expect(isDisabled(button)).toBe(true);

    await setDate(user);
    expect(isDisabled(button)).toBe(true);

    await setTime(user);
    expect(isDisabled(button)).toBe(false);
  });

  it("stays disabled while busy even when the trip is complete", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy onSubmit={() => {}} />);
    await completeTrip(user);
    await setDate(user);
    await setTime(user);
    expect(isDisabled(planButton())).toBe(true);
  });

  it("submits the request with coordinates, ISO departure, load and interval", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const onSubmit = vi.fn();
    render(<TripForm busy={false} onSubmit={onSubmit} />);
    await completeTrip(user);
    await setDate(user);
    await setTime(user);
    await user.click(planButton());

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({
      origin: "32.78,-96.8",
      destination: "39.74,-104.99",
      departure: new Date(DEPARTURE).toISOString(),
      load_lb: 35000,
      interval_miles: 25,
    });
  });

  it("marks the default interval as the checked segment", () => {
    render(<TripForm busy={false} onSubmit={() => {}} />);
    expect(screen.getByRole("radio", { name: "25 mi" }).getAttribute("data-checked")).not.toBeNull();
    expect(screen.getByRole("radio", { name: "10 mi" }).getAttribute("data-checked")).toBeNull();
  });

  it("keeps Plan trip disabled when the departure is earlier than now", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy={false} onSubmit={() => {}} />);
    await completeTrip(user);
    await setDate(user, "2026-12-17");
    await setTime(user);
    expect(isDisabled(planButton())).toBe(true);
  });

  it("rejects a time earlier than now on today and shows a hint", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy={false} onSubmit={() => {}} />);
    await completeTrip(user);
    await setDate(user, DATE);
    await setTime(user, "0700");
    expect(isDisabled(planButton())).toBe(true);
    expect(screen.getByText("Choose a time later than now.")).toBeTruthy();
  });

  it("enables Plan trip for a future departure", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy={false} onSubmit={() => {}} />);
    await completeTrip(user);
    await setDate(user, DATE);
    await setTime(user, "1000");
    expect(isDisabled(planButton())).toBe(false);
    expect(screen.queryByText("Choose a time later than now.")).toBeNull();
  });

  it("shows the pending label and aria-busy while busy", () => {
    render(<TripForm busy onSubmit={() => {}} />);
    const button = screen.getByRole("button", { name: "Planning route…" });
    expect(isDisabled(button as HTMLButtonElement)).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("shows Plan trip when not busy", () => {
    render(<TripForm busy={false} onSubmit={() => {}} />);
    expect(screen.getByRole("button", { name: "Plan trip" })).toBeTruthy();
    expect(screen.queryByText("Planning route…")).toBeNull();
  });

  it("pre-fills load and interval from the URL", () => {
    window.history.replaceState(null, "", "/?load=40000&every=50");
    render(<TripForm busy={false} onSubmit={() => {}} />);
    expect((screen.getByRole("textbox", { name: "Load (lb)" }) as HTMLInputElement).value).toBe("40,000");
    expect(screen.getByRole("radio", { name: "50 mi" }).getAttribute("data-checked")).not.toBeNull();
    expect(screen.getByRole("radio", { name: "25 mi" }).getAttribute("data-checked")).toBeNull();
  });

  it("writes a changed load to the URL", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy={false} onSubmit={() => {}} />);
    const load = screen.getByRole("textbox", { name: "Load (lb)" });
    await user.clear(load);
    await user.type(load, "40000");
    expect(window.location.search).toContain("load=40000");
  });

  it("keeps a cleared load cleared instead of restoring the default", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy={false} onSubmit={() => {}} />);
    const load = screen.getByRole("textbox", { name: "Load (lb)" }) as HTMLInputElement;
    await user.clear(load);
    expect(load.value).not.toBe("35,000");
    expect(window.location.search).toContain("load=0");
  });

  it("does not write the default interval to the URL", async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    render(<TripForm busy={false} onSubmit={() => {}} />);
    await user.click(screen.getByRole("radio", { name: "50 mi" }));
    expect(window.location.search).toContain("every=50");
    await user.click(screen.getByRole("radio", { name: "25 mi" }));
    expect(window.location.search).not.toContain("every");
  });
});
