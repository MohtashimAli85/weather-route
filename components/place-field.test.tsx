import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PlaceField } from "@/components/place-field";
import { searchPlaces } from "@/lib/api";
import type { Place } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  searchPlaces: vi.fn(),
}));

const austin: Place = { label: "Austin, TX", lat: 30.27, lon: -97.74 };
const dallas: Place = { label: "Dallas, TX", lat: 32.78, lon: -96.8 };

afterEach(cleanup);

beforeEach(() => {
  vi.mocked(searchPlaces).mockReset();
  vi.mocked(searchPlaces).mockResolvedValue([austin, dallas]);
});

describe("PlaceField", () => {
  it("names the input with its visible label", () => {
    render(<PlaceField label="Origin" value={null} onChange={() => {}} />);
    expect(screen.getByRole("combobox", { name: "Origin" })).toBeTruthy();
  });

  it("shows the 3-letter hint under the input", () => {
    render(<PlaceField label="Origin" value={null} onChange={() => {}} />);
    expect(screen.getByText("Type at least 3 letters, then pick a result.")).toBeTruthy();
  });

  it("tells the user to type 3 letters when the query is empty", async () => {
    const user = userEvent.setup();
    render(<PlaceField label="Origin" value={null} onChange={() => {}} />);
    await user.click(screen.getByRole("combobox", { name: "Origin" }));
    expect(await screen.findByText("Type at least 3 letters.")).toBeTruthy();
  });

  it("does not search for fewer than 3 characters", async () => {
    const user = userEvent.setup();
    render(<PlaceField label="Origin" value={null} onChange={() => {}} />);
    await user.type(screen.getByRole("combobox", { name: "Origin" }), "Au");
    expect(searchPlaces).not.toHaveBeenCalled();
  });

  it("searches at 3 characters and shows the option labels", async () => {
    const user = userEvent.setup();
    render(<PlaceField label="Origin" value={null} onChange={() => {}} />);
    await user.type(screen.getByRole("combobox", { name: "Origin" }), "Aus");
    await waitFor(() => expect(searchPlaces).toHaveBeenCalledWith("Aus", expect.any(AbortSignal)));
    expect(await screen.findByText("Austin, TX")).toBeTruthy();
    expect(screen.getByText("Dallas, TX")).toBeTruthy();
  });

  it("calls onChange with the selected Place", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PlaceField label="Origin" value={null} onChange={onChange} />);
    await user.type(screen.getByRole("combobox", { name: "Origin" }), "Dal");
    await user.click(await screen.findByText("Dallas, TX"));
    expect(onChange).toHaveBeenCalledWith(dallas);
  });

  it("calls onChange with null when the input is cleared", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<PlaceField label="Origin" value={null} onChange={onChange} />);
    const input = screen.getByRole("combobox", { name: "Origin" });
    await user.type(input, "Aus");
    await user.clear(input);
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
