import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RouteMap, type RouteMapProps } from "@/components/route-map";
import type { TruckPosition } from "@/lib/truck";
import type { Heatmap, PlannedRoute } from "@/lib/types";

const mocks = vi.hoisted(() => {
  type Listener = (event?: unknown) => void;

  class FakeBounds {
    points: unknown[] = [];
    extend(point: unknown) {
      this.points.push(point);
      return this;
    }
  }

  class FakeNavigationControl {
    static instances: FakeNavigationControl[] = [];
    options: Record<string, unknown>;
    constructor(options: Record<string, unknown>) {
      this.options = options;
      FakeNavigationControl.instances.push(this);
    }
  }

  class FakePopup {
    static instances: FakePopup[] = [];
    lngLat: unknown = null;
    content: Node | null = null;
    setLngLat = vi.fn((lngLat: unknown) => {
      this.lngLat = lngLat;
      return this;
    });
    setDOMContent = vi.fn((node: Node) => {
      this.content = node;
      return this;
    });
    addTo = vi.fn(() => this);
    remove = vi.fn(() => this);
    constructor(public options: Record<string, unknown>) {
      FakePopup.instances.push(this);
    }
  }

  class FakeMap {
    static instances: FakeMap[] = [];
    options: Record<string, unknown>;
    listeners: Record<string, Listener> = {};
    sources: Record<string, { setData: ReturnType<typeof vi.fn> }> = {};
    layers: Record<string, unknown> = {};
    addSource = vi.fn((id: string) => {
      this.sources[id] = { setData: vi.fn() };
    });
    addLayer = vi.fn((layer: { id: string }) => {
      this.layers[layer.id] = layer;
    });
    addControl = vi.fn();
    setPaintProperty = vi.fn();
    setLayoutProperty = vi.fn();
    fitBounds = vi.fn();
    resize = vi.fn();
    remove = vi.fn();
    getCanvas = vi.fn(() => ({ style: { cursor: "" } }));
    getSource = vi.fn((id: string) => this.sources[id]);
    getLayer = vi.fn((id: string) => this.layers[id]);
    on = vi.fn((type: string, layerOrListener: string | Listener, maybeListener?: Listener) => {
      const key = typeof layerOrListener === "string" ? `${type}:${layerOrListener}` : type;
      this.listeners[key] = (typeof layerOrListener === "string" ? maybeListener : layerOrListener) as Listener;
    });

    constructor(options: Record<string, unknown>) {
      this.options = options;
      FakeMap.instances.push(this);
    }

    fire(key: string, event?: unknown) {
      this.listeners[key]?.(event);
    }
  }

  const setWorkerUrl = vi.fn();

  return { FakeMap, FakeBounds, FakeNavigationControl, FakePopup, setWorkerUrl };
});

vi.mock("maplibre-gl", () => ({
  Map: mocks.FakeMap,
  LngLatBounds: mocks.FakeBounds,
  NavigationControl: mocks.FakeNavigationControl,
  Popup: mocks.FakePopup,
  setWorkerUrl: mocks.setWorkerUrl,
}));

const checkpoint = (index: number) => ({
  index,
  lat: 40 + index,
  lon: -100 - index,
  mile: index * 10,
  eta: "2026-12-19T08:00:00Z",
  miles_covered: index * 10,
  weather: { wind_mph: 12, rain_in_hr: 0.1, snow_in_hr: 0 },
  levels: { wind: "low", rain: "low", snow: "low", load_adjusted_wind: "low", overall: "moderate" },
  level: "moderate",
});

const route = (id: string): PlannedRoute =>
  ({
    id,
    label: `Route ${id}`,
    distance_miles: 120,
    duration_s: 7200,
    arrival: "2026-12-19T10:00:00Z",
    elapsed_s: 7200,
    stops: [],
    geometry: [
      [-100, 40],
      [-101, 41],
    ],
    checkpoints: [checkpoint(0), checkpoint(1)],
    score: { severe_miles: 0, high_miles: 0, no_travel_miles: 0, avg_risk: 0, no_travel: false },
  }) as PlannedRoute;

const routeWithStops = (id: string, mile: number): PlannedRoute => ({
  ...route(id),
  stops: [{ kind: "break", start: "2026-12-19T09:00:00Z", end: "2026-12-19T09:30:00Z", mile }],
});

const heatmap: Heatmap = {
  start: "2026-12-19T08:00:00Z",
  hours: 48,
  points: [{ lat: 40, lon: -100, levels: [0, 1, 2], wind: [1, 2, 3], rain: [0, 0, 0], snow: [0, 0, 0] }],
};

const baseProps: RouteMapProps = {
  routes: [route("a"), route("b")],
  selectedId: "a",
  recommendedId: "b",
  heatmap: null,
  hour: 0,
  showHeatmap: true,
};

async function renderLoadedMap(props: Partial<RouteMapProps> = {}) {
  const view = render(<RouteMap {...baseProps} {...props} />);
  await waitFor(() => expect(mocks.FakeMap.instances).toHaveLength(1));
  const map = mocks.FakeMap.instances[0];
  act(() => map.fire("load"));
  return { ...view, map };
}

const checkpointFeature = {
  properties: {
    routeId: "b",
    label: "Route B",
    index: 1,
    level: "high",
    eta: "2026-12-19T08:00:00Z",
    mile: 10,
    windMph: 12,
    rainInHr: 0.1,
    snowInHr: 0,
  },
  geometry: { type: "Point", coordinates: [-101, 41] },
};

function sourceData(map: { addSource: { mock: { calls: unknown[][] } } }, id: string) {
  const call = map.addSource.mock.calls.find(([sourceId]) => sourceId === id);
  return (call?.[1] as { data: { features: { properties: Record<string, unknown> }[] } }).data;
}

const truckAt = (status: TruckPosition["status"]): TruckPosition => ({
  lon: -105,
  lat: 42,
  mile: 50,
  totalMiles: 120,
  status,
  stop: null,
  arrivalMs: 0,
});

afterEach(() => {
  cleanup();
  mocks.FakeMap.instances = [];
  mocks.FakeNavigationControl.instances = [];
  mocks.FakePopup.instances = [];
  vi.clearAllMocks();
});

describe("RouteMap", () => {
  it("creates the map with the openfreemap style", async () => {
    const { map } = await renderLoadedMap();
    expect(map.options.style).toBe("https://tiles.openfreemap.org/styles/liberty");
    expect(map.options.zoom).toBe(4);
  });

  it("sets the maplibre worker url before creating the map", async () => {
    await renderLoadedMap();
    expect(mocks.setWorkerUrl).toHaveBeenCalledWith("/maplibre-gl-worker.mjs");
  });

  it("adds a navigation control without compass in the top-right", async () => {
    const { map } = await renderLoadedMap();
    expect(mocks.FakeNavigationControl.instances).toHaveLength(1);
    expect(mocks.FakeNavigationControl.instances[0].options).toEqual({ showCompass: false });
    expect(map.addControl).toHaveBeenCalledWith(mocks.FakeNavigationControl.instances[0], "top-right");
  });

  it("adds routes and checkpoints sources after load", async () => {
    const { map } = await renderLoadedMap();
    expect(map.sources).toHaveProperty("routes");
    expect(map.sources).toHaveProperty("checkpoints");
    expect(map.layers).toHaveProperty("routes");
    expect(map.layers).toHaveProperty("checkpoints");
  });

  it("adds a truck source and a top circle layer after load", async () => {
    const { map } = await renderLoadedMap();
    expect(map.sources).toHaveProperty("truck");
    expect(map.layers).toHaveProperty("truck");
    expect(map.layers.truck).toMatchObject({ type: "circle", source: "truck" });
    expect(Object.keys(map.layers).at(-1)).toBe("truck");
  });

  it("moves the truck point when the truck prop changes and clears it on null", async () => {
    const { map, rerender } = await renderLoadedMap();
    map.sources.truck.setData.mockClear();

    rerender(<RouteMap {...baseProps} truck={{ lon: -105, lat: 42, mile: 50, totalMiles: 120, status: "en_route", stop: null, arrivalMs: 0 }} />);
    expect(map.sources.truck.setData).toHaveBeenLastCalledWith({
      type: "FeatureCollection",
      features: [expect.objectContaining({ geometry: { type: "Point", coordinates: [-105, 42] } })],
    });

    rerender(<RouteMap {...baseProps} truck={null} />);
    expect(map.sources.truck.setData).toHaveBeenLastCalledWith({ type: "FeatureCollection", features: [] });
  });

  it("adds no heatmap source when heatmap is null", async () => {
    const { map } = await renderLoadedMap({ heatmap: null });
    expect(map.sources).not.toHaveProperty("heatmap");
  });

  it("adds the heatmap as a circle layer coloured by risk level", async () => {
    const { map } = await renderLoadedMap({ heatmap });
    expect(map.layers.heatmap).toMatchObject({ type: "circle", source: "heatmap" });
    expect(map.layers.heatmap).toHaveProperty("paint.circle-color");
  });

  it("changes only the heatmap colour when the hour changes", async () => {
    const { map, rerender } = await renderLoadedMap({ heatmap });
    expect(map.sources).toHaveProperty("heatmap");
    map.setPaintProperty.mockClear();
    map.sources.heatmap.setData.mockClear();

    rerender(<RouteMap {...baseProps} heatmap={heatmap} hour={5} />);

    expect(map.setPaintProperty).toHaveBeenCalledWith("heatmap", "circle-color", expect.anything());
    expect(map.sources.heatmap.setData).not.toHaveBeenCalled();
  });

  it("drives the heatmap opacity from the hour's intensity", async () => {
    const { map } = await renderLoadedMap({ heatmap });
    expect(map.layers.heatmap).toMatchObject({ paint: { "circle-opacity": ["+", 0.2, ["*", 0.7, ["get", "i0"]]] } });
  });

  it("updates the heatmap opacity when the hour changes, without resetting the source", async () => {
    const { map, rerender } = await renderLoadedMap({ heatmap });
    map.setPaintProperty.mockClear();
    map.sources.heatmap.setData.mockClear();

    rerender(<RouteMap {...baseProps} heatmap={heatmap} hour={5} />);

    expect(map.setPaintProperty).toHaveBeenCalledWith("heatmap", "circle-opacity", ["+", 0.2, ["*", 0.7, ["get", "i5"]]]);
    expect(map.sources.heatmap.setData).not.toHaveBeenCalled();
  });

  it("toggles heatmap visibility", async () => {
    const { map, rerender } = await renderLoadedMap({ heatmap });
    rerender(<RouteMap {...baseProps} heatmap={heatmap} showHeatmap={false} />);
    expect(map.setLayoutProperty).toHaveBeenCalledWith("heatmap", "visibility", "none");
  });

  it("calls onCheckpointSelect and opens a popup when a checkpoint is clicked", async () => {
    const onCheckpointSelect = vi.fn();
    const { map } = await renderLoadedMap({ onCheckpointSelect });
    act(() => map.fire("click:checkpoints", { features: [checkpointFeature] }));
    expect(onCheckpointSelect).toHaveBeenCalledWith("b", 1);
    expect(mocks.FakePopup.instances).toHaveLength(1);
    const popup = mocks.FakePopup.instances[0];
    expect(popup.options).toEqual({ closeButton: true, maxWidth: "260px" });
    expect(popup.setLngLat).toHaveBeenCalledWith([-101, 41]);
    const text = popup.content?.textContent ?? "";
    expect(text).toContain("Route B · mile 10");
    expect(text).toContain("ETA:");
    expect(text).toContain("Risk: High");
  });

  it("calls onRouteSelect when a route is clicked", async () => {
    const onRouteSelect = vi.fn();
    const { map } = await renderLoadedMap({ onRouteSelect });
    act(() => map.fire("click:routes", { features: [{ properties: { routeId: "b" } }] }));
    expect(onRouteSelect).toHaveBeenCalledWith("b");
  });

  it("fits bounds once on load when routes arrived before load", async () => {
    render(<RouteMap {...baseProps} />);
    await waitFor(() => expect(mocks.FakeMap.instances).toHaveLength(1));
    const map = mocks.FakeMap.instances[0];
    expect(map.fitBounds).not.toHaveBeenCalled();
    act(() => map.fire("load"));
    expect(map.fitBounds).toHaveBeenCalledTimes(1);
  });

  it("removes the map on unmount", async () => {
    const { map, unmount } = await renderLoadedMap();
    unmount();
    expect(map.remove).toHaveBeenCalledTimes(1);
  });

  it("marks the truck feature as resting only while the truck is resting", async () => {
    const { map, rerender } = await renderLoadedMap({ truck: truckAt("resting") });
    expect(sourceData(map, "truck").features[0].properties).toEqual({ resting: true });

    map.sources.truck.setData.mockClear();
    rerender(<RouteMap {...baseProps} truck={truckAt("en_route")} />);
    expect(map.sources.truck.setData).toHaveBeenLastCalledWith({
      type: "FeatureCollection",
      features: [expect.objectContaining({ properties: { resting: false } })],
    });
  });

  it("adds stop markers for the selected route before the truck layer", async () => {
    const { map } = await renderLoadedMap({ routes: [routeWithStops("a", 20), routeWithStops("b", 40)], selectedId: "a" });
    expect(map.sources).toHaveProperty("stops");
    expect(map.layers.stops).toMatchObject({ type: "circle", source: "stops" });
    const features = sourceData(map, "stops").features;
    expect(features).toHaveLength(1);
    expect(features[0].properties).toMatchObject({ routeId: "a", label: "30 min break", mile: 20 });
    const layerIds = Object.keys(map.layers);
    expect(layerIds.indexOf("stops")).toBeLessThan(layerIds.indexOf("truck"));
  });

  it("re-points the stop markers when the selected route changes", async () => {
    const { map, rerender } = await renderLoadedMap({ routes: [routeWithStops("a", 20), routeWithStops("b", 40)], selectedId: "a" });
    map.sources.stops.setData.mockClear();

    rerender(<RouteMap {...baseProps} routes={[routeWithStops("a", 20), routeWithStops("b", 40)]} selectedId="b" />);
    expect(map.sources.stops.setData).toHaveBeenLastCalledWith({
      type: "FeatureCollection",
      features: [expect.objectContaining({ properties: expect.objectContaining({ routeId: "b", mile: 40 }) })],
    });
  });

  it("opens a stop popup with its label, mile and times when a stop is clicked", async () => {
    const { map } = await renderLoadedMap({ routes: [routeWithStops("a", 20)], selectedId: "a" });
    const stop = sourceData(map, "stops").features[0];
    act(() => map.fire("click:stops", { features: [{ ...stop, geometry: { type: "Point", coordinates: [-100, 40] } }] }));
    expect(mocks.FakePopup.instances).toHaveLength(1);
    const popup = mocks.FakePopup.instances[0];
    expect(popup.setLngLat).toHaveBeenCalledWith([-100, 40]);
    const text = popup.content?.textContent ?? "";
    expect(text).toContain("30 min break");
    expect(text).toContain("Mile 20");
    expect(text).toContain("From");
    expect(text).toContain("Until");
  });
});
