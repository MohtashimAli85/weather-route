"use client";

import { useEffect, useRef } from "react";
import type { GeoJSONSource, Map as MapLibreMap, LayerSpecification, ExpressionSpecification, Popup as MapLibrePopup } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { checkpointPoints, formatEta, heatmapLevelExpression, heatmapPoints, heatmapWindExpression, routeLines, stopPoints, type CheckpointProps, type StopProps } from "@/lib/geojson";
import { LEVEL_COLORS, LEVEL_LABELS } from "@/lib/risk";
import type { TruckPosition } from "@/lib/truck";
import type { Heatmap, PlannedRoute } from "@/lib/types";

type MapLibre = typeof import("maplibre-gl");

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const EMPTY_COLLECTION = { type: "FeatureCollection" as const, features: [] };

export type RouteMapProps = {
  routes: PlannedRoute[];
  selectedId: string | null;
  recommendedId: string | null;
  heatmap: Heatmap | null;
  hour: number;
  showHeatmap: boolean;
  truck?: TruckPosition | null;
  onCheckpointSelect?: (routeId: string, index: number) => void;
  onRouteSelect?: (routeId: string) => void;
};

const levelColorExpression = [
  "match",
  ["get", "level"],
  "low", LEVEL_COLORS.low,
  "moderate", LEVEL_COLORS.moderate,
  "high", LEVEL_COLORS.high,
  "severe", LEVEL_COLORS.severe,
  "no_travel", LEVEL_COLORS.no_travel,
  "#6b7280",
] as ExpressionSpecification;

function heatmapColor(hour: number): ExpressionSpecification {
  return [
    "match",
    heatmapLevelExpression(hour),
    0, LEVEL_COLORS.low,
    1, LEVEL_COLORS.moderate,
    2, LEVEL_COLORS.high,
    3, LEVEL_COLORS.severe,
    4, LEVEL_COLORS.no_travel,
    "#6b7280",
  ] as ExpressionSpecification;
}

function heatmapOpacity(hour: number): ExpressionSpecification {
  return [
    "max",
    ["interpolate", ["linear"], heatmapWindExpression(hour), 0, 0.08, 25, 0.4, 55, 0.7],
    ["match", heatmapLevelExpression(hour), 1, 0.5, 2, 0.6, 3, 0.7, 4, 0.75, 0],
  ] as ExpressionSpecification;
}

function truckData(truck: TruckPosition | null | undefined) {
  if (!truck) return EMPTY_COLLECTION;
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [truck.lon, truck.lat] },
        properties: { resting: truck.status === "resting" },
      },
    ],
  };
}

function selectedRoute(props: RouteMapProps): PlannedRoute | null {
  return props.routes.find((route) => route.id === props.selectedId) ?? null;
}

function addHeatmap(map: MapLibreMap, heatmap: Heatmap, hour: number, showHeatmap: boolean) {
  map.addSource("heatmap", { type: "geojson", data: heatmapPoints(heatmap) });
  map.addLayer(
    {
      id: "heatmap",
      type: "circle",
      source: "heatmap",
      layout: { visibility: showHeatmap ? "visible" : "none" },
      paint: {
        "circle-color": heatmapColor(hour),
        "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 3, 3, 6, 22, 9, 180],
        "circle-blur": 0.8,
        "circle-opacity": heatmapOpacity(hour),
        "circle-stroke-width": 0,
      },
    } as LayerSpecification,
    "routes",
  );
}

function fitToRoutes(map: MapLibreMap, lib: MapLibre, routes: PlannedRoute[]) {
  if (routes.length === 0) return;
  const bounds = new lib.LngLatBounds();
  for (const route of routes) {
    for (const coordinate of route.geometry) bounds.extend(coordinate);
  }
  map.fitBounds(bounds, { padding: 40 });
}

function checkpointPopupContent(props: CheckpointProps): HTMLElement {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = `${props.label} · mile ${props.mile}`;
  root.append(title);
  for (const line of [
    `ETA: ${formatEta(props.eta)}`,
    `Risk: ${LEVEL_LABELS[props.level]}`,
    `Wind: ${props.windMph} mph`,
    `Rain: ${props.rainInHr} in/hr`,
    `Snow: ${props.snowInHr} in/hr`,
  ]) {
    const row = document.createElement("div");
    row.textContent = line;
    root.append(row);
  }
  return root;
}

function stopPopupContent(props: StopProps): HTMLElement {
  const root = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = props.label;
  root.append(title);
  for (const line of [
    `Mile ${Math.round(props.mile)}`,
    `From ${formatEta(props.start)}`,
    `Until ${formatEta(props.end)}`,
  ]) {
    const row = document.createElement("div");
    row.textContent = line;
    root.append(row);
  }
  return root;
}

export function RouteMap(props: RouteMapProps) {
  const { routes, selectedId, recommendedId, heatmap, hour, showHeatmap, truck } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const libRef = useRef<MapLibre | null>(null);
  const loadedRef = useRef(false);
  const popupRef = useRef<MapLibrePopup | null>(null);
  const propsRef = useRef(props);

  useEffect(() => {
    propsRef.current = props;
  });

  useEffect(() => {
    let cancelled = false;
    let map: MapLibreMap | undefined;
    let observer: ResizeObserver | undefined;

    void import("maplibre-gl").then((lib) => {
      if (cancelled || !containerRef.current) return;
      libRef.current = lib;
      lib.setWorkerUrl("/maplibre-gl-worker.mjs");
      map = new lib.Map({ container: containerRef.current, style: STYLE_URL, center: [-98.5, 39.8], zoom: 4 });
      mapRef.current = map;
      const created = map;
      created.on("error", (event) => console.error(event.error));
      created.addControl(new lib.NavigationControl({ showCompass: false }), "top-right");

      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => {
          created.resize();
          const current = propsRef.current;
          if (current.routes.length > 0) fitToRoutes(created, lib, current.routes);
        });
        observer.observe(containerRef.current);
      }

      created.on("load", () => {
        const current = propsRef.current;
        created.addSource("routes", {
          type: "geojson",
          data: routeLines(current.routes, current.selectedId, current.recommendedId),
        });
        created.addLayer({
          id: "routes",
          type: "line",
          source: "routes",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": [
              "case",
              ["get", "selected"], "#1d4ed8",
              ["get", "recommended"], "#15803d",
              "#6b7280",
            ],
            "line-width": ["case", ["get", "selected"], 6, ["get", "recommended"], 5, 3],
          },
        });
        created.addSource("checkpoints", { type: "geojson", data: checkpointPoints(current.routes) });
        created.addLayer({
          id: "checkpoints",
          type: "circle",
          source: "checkpoints",
          paint: {
            "circle-color": levelColorExpression,
            "circle-radius": 5,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 1.5,
          },
        });
        if (current.heatmap) addHeatmap(created, current.heatmap, current.hour, current.showHeatmap);
        created.addSource("stops", { type: "geojson", data: stopPoints(selectedRoute(current)) });
        created.addLayer({
          id: "stops",
          type: "circle",
          source: "stops",
          paint: {
            "circle-radius": 6,
            "circle-color": "#ffffff",
            "circle-stroke-color": "#f59e0b",
            "circle-stroke-width": 3,
          },
        });
        created.addSource("truck", { type: "geojson", data: truckData(current.truck) });
        created.addLayer({
          id: "truck",
          type: "circle",
          source: "truck",
          paint: {
            "circle-radius": 8,
            "circle-color": ["case", ["get", "resting"], "#f59e0b", "#111827"] as ExpressionSpecification,
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 3,
          },
        });
        loadedRef.current = true;
        fitToRoutes(created, lib, current.routes);
      });

      created.on("click", "checkpoints", (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        const props = feature.properties as CheckpointProps;
        propsRef.current.onCheckpointSelect?.(props.routeId, props.index);
        const coordinates = (feature.geometry as unknown as { coordinates: [number, number] }).coordinates;
        popupRef.current?.remove();
        popupRef.current = new lib.Popup({ closeButton: true, maxWidth: "260px" })
          .setLngLat(coordinates)
          .setDOMContent(checkpointPopupContent(props))
          .addTo(created);
      });
      created.on("mouseenter", "checkpoints", () => {
        created.getCanvas().style.cursor = "pointer";
      });
      created.on("mouseleave", "checkpoints", () => {
        created.getCanvas().style.cursor = "";
      });

      created.on("click", "stops", (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        const props = feature.properties as StopProps;
        const coordinates = (feature.geometry as unknown as { coordinates: [number, number] }).coordinates;
        popupRef.current?.remove();
        popupRef.current = new lib.Popup({ closeButton: true, maxWidth: "260px" })
          .setLngLat(coordinates)
          .setDOMContent(stopPopupContent(props))
          .addTo(created);
      });
      created.on("mouseenter", "stops", () => {
        created.getCanvas().style.cursor = "pointer";
      });
      created.on("mouseleave", "stops", () => {
        created.getCanvas().style.cursor = "";
      });

      created.on("click", "routes", (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        propsRef.current.onRouteSelect?.((feature.properties as { routeId: string }).routeId);
      });
      created.on("mouseenter", "routes", () => {
        created.getCanvas().style.cursor = "pointer";
      });
      created.on("mouseleave", "routes", () => {
        created.getCanvas().style.cursor = "";
      });
    });

    return () => {
      cancelled = true;
      loadedRef.current = false;
      observer?.disconnect();
      popupRef.current?.remove();
      popupRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!loadedRef.current || !map) return;
    (map.getSource("routes") as GeoJSONSource).setData(routeLines(routes, selectedId, recommendedId));
  }, [routes, selectedId, recommendedId]);

  useEffect(() => {
    const map = mapRef.current;
    const lib = libRef.current;
    if (!loadedRef.current || !map || !lib) return;
    fitToRoutes(map, lib, routes);
  }, [routes]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loadedRef.current || !map) return;
    (map.getSource("stops") as GeoJSONSource).setData(stopPoints(selectedRoute(propsRef.current)));
  }, [routes, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loadedRef.current || !map) return;
    (map.getSource("checkpoints") as GeoJSONSource).setData(checkpointPoints(routes));
  }, [routes]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loadedRef.current || !map) return;
    const source = map.getSource("heatmap") as GeoJSONSource | undefined;
    if (!heatmap) {
      source?.setData(EMPTY_COLLECTION);
      return;
    }
    if (source) {
      source.setData(heatmapPoints(heatmap));
      return;
    }
    addHeatmap(map, heatmap, propsRef.current.hour, propsRef.current.showHeatmap);
  }, [heatmap]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loadedRef.current || !map || !map.getLayer("heatmap")) return;
    map.setPaintProperty("heatmap", "circle-color", heatmapColor(hour));
    map.setPaintProperty("heatmap", "circle-opacity", heatmapOpacity(hour));
  }, [hour]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loadedRef.current || !map) return;
    (map.getSource("truck") as GeoJSONSource | undefined)?.setData(truckData(truck));
  }, [truck]);

  useEffect(() => {
    const map = mapRef.current;
    if (!loadedRef.current || !map || !map.getLayer("heatmap")) return;
    map.setLayoutProperty("heatmap", "visibility", showHeatmap ? "visible" : "none");
  }, [showHeatmap]);

  return <div ref={containerRef} style={{ height: "100%" }} />;
}
