import { describe, it, expect, vi, afterEach } from "vitest";
import { ApiError, fetchPlan, searchPlaces } from "@/lib/api";
import type { PlanRequest, PlanResponse } from "@/lib/types";

const request: PlanRequest = {
  origin: "Austin, TX",
  destination: "Dallas, TX",
  departure: "2026-12-20T08:00",
  load_lb: 1000,
  interval_miles: 25,
};

const planResponse = {
  interval_miles: 25,
  routes: [],
  recommendation: { route_id: null, do_not_drive: true, reason: "test" },
  heatmap: { start: "", hours: 0, points: [] },
} as unknown as PlanResponse;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("API base URL", () => {
  it("uses relative URLs when NEXT_PUBLIC_API_URL is unset", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "");
    vi.resetModules();
    const api = await import("@/lib/api");
    const mock = vi.fn().mockResolvedValue(jsonResponse(planResponse));
    vi.stubGlobal("fetch", mock);

    await api.fetchPlan(request);

    expect(mock.mock.calls[0][0]).toBe("/api/plan");
  });

  it("prefixes URLs with NEXT_PUBLIC_API_URL without a trailing slash", async () => {
    vi.stubEnv("NEXT_PUBLIC_API_URL", "https://api.example.com/");
    vi.resetModules();
    const api = await import("@/lib/api");
    const mock = vi.fn().mockImplementation(async () => jsonResponse({ ...planResponse, results: [] }));
    vi.stubGlobal("fetch", mock);

    await api.fetchPlan(request);
    await api.searchPlaces("Dallas");

    expect(mock.mock.calls[0][0]).toBe("https://api.example.com/api/plan");
    expect(mock.mock.calls[1][0]).toBe("https://api.example.com/api/geocode?q=Dallas");
  });
});

describe("fetchPlan", () => {
  it("POSTs JSON to /api/plan and returns the parsed body", async () => {
    const mock = vi.fn().mockResolvedValue(jsonResponse(planResponse));
    vi.stubGlobal("fetch", mock);

    const result = await fetchPlan(request);

    expect(mock).toHaveBeenCalledTimes(1);
    const [url, init] = mock.mock.calls[0];
    expect(url).toBe("/api/plan");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual(request);
    expect(result).toEqual(planResponse);
  });

  it("passes the abort signal to fetch", async () => {
    const mock = vi.fn().mockResolvedValue(jsonResponse(planResponse));
    vi.stubGlobal("fetch", mock);
    const controller = new AbortController();

    await fetchPlan(request, controller.signal);

    expect(mock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it("throws ApiError with the server error message on a non-ok response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "bad" }, 400)));

    const promise = fetchPlan(request);
    await expect(promise).rejects.toBeInstanceOf(ApiError);
    await expect(promise).rejects.toMatchObject({ message: "bad", status: 400 });
  });

  it("throws ApiError with a generic message when the error body is not JSON", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>oops</html>", { status: 502 })));

    await expect(fetchPlan(request)).rejects.toMatchObject({
      message: "Request failed with status 502",
      status: 502,
    });
  });

  it("throws ApiError with a generic message when the error body has no error field", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ detail: "nope" }, 500)));

    await expect(fetchPlan(request)).rejects.toMatchObject({
      message: "Request failed with status 500",
      status: 500,
    });
  });

  it("throws ApiError with a friendly message when the network request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(fetchPlan(request)).rejects.toMatchObject({
      name: "ApiError",
      message: "Could not reach the server. Is the backend running?",
    });
  });

  it("rethrows abort errors unchanged", async () => {
    const abort = new DOMException("The operation was aborted.", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abort));

    const promise = fetchPlan(request);
    await expect(promise).rejects.toBe(abort);
    await expect(promise).rejects.not.toBeInstanceOf(ApiError);
  });
});

describe("searchPlaces", () => {
  it("GETs /api/geocode with the encoded query and returns results", async () => {
    const results = [{ label: "Dallas, TX", lat: 32.78, lon: -96.8 }];
    const mock = vi.fn().mockResolvedValue(jsonResponse({ results }));
    vi.stubGlobal("fetch", mock);

    const places = await searchPlaces("Dallas");

    const url = mock.mock.calls[0][0] as string;
    expect(url.startsWith("/api/geocode?")).toBe(true);
    expect(url).toContain("q=Dallas");
    expect(places).toEqual(results);
  });

  it("passes the abort signal to fetch", async () => {
    const mock = vi.fn().mockResolvedValue(jsonResponse({ results: [] }));
    vi.stubGlobal("fetch", mock);
    const controller = new AbortController();

    await searchPlaces("Dallas", controller.signal);

    expect(mock.mock.calls[0][1].signal).toBe(controller.signal);
  });

  it("throws ApiError with the server error message on a non-ok response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "Geocoder down" }, 503)));

    await expect(searchPlaces("Dallas")).rejects.toMatchObject({ message: "Geocoder down", status: 503 });
  });

  it("throws ApiError with a friendly message when the network request fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(searchPlaces("Dallas")).rejects.toMatchObject({
      name: "ApiError",
      message: "Could not reach the server. Is the backend running?",
    });
  });
});
