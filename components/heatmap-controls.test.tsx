import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HeatmapControls } from "./heatmap-controls";

afterEach(cleanup);

const baseProps = {
  hour: 0,
  onHourChange: vi.fn(),
  showHeatmap: false,
  onShowHeatmapChange: vi.fn(),
  summary: "Max wind 20 mph · No rain or snow · All Low",
  truckLabel: null,
};

describe("HeatmapControls", () => {
  it("names the slider Forecast hour and shows a readable time with the hour offset for startIso", () => {
    render(<HeatmapControls {...baseProps} startIso="2026-12-20T14:00:00.000Z" />);

    expect(screen.getByRole("slider", { name: "Forecast hour" })).toBeTruthy();
    const text = screen.getByText(/\(\+0 h\)$/);
    expect(text.textContent).toContain(":");
  });

  it("shows Hour +N when startIso is null", () => {
    render(<HeatmapControls {...baseProps} hour={5} startIso={null} />);

    expect(screen.getByText("Hour +5")).toBeTruthy();
  });

  it("toggles the heatmap switch and reports true when it was off", async () => {
    const onShowHeatmapChange = vi.fn();
    render(<HeatmapControls {...baseProps} onShowHeatmapChange={onShowHeatmapChange} startIso={null} />);

    await userEvent.click(screen.getByRole("switch", { name: "Show weather heatmap" }));

    expect(onShowHeatmapChange).toHaveBeenCalledWith(true);
  });

  it("renders the summary and the truck label", () => {
    render(<HeatmapControls {...baseProps} startIso={null} truckLabel="Fastest: Truck at mile 40 of 100" />);

    expect(screen.getByText("Max wind 20 mph · No rain or snow · All Low")).toBeTruthy();
    expect(screen.getByText("Fastest: Truck at mile 40 of 100")).toBeTruthy();
  });

  it("omits the truck label when it is null", () => {
    const { container } = render(<HeatmapControls {...baseProps} startIso={null} />);

    expect(screen.getByText("Max wind 20 mph · No rain or snow · All Low")).toBeTruthy();
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });
});
