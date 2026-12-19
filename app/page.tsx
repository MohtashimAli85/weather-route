"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { OverlayHost } from "@ui-sdk/react/overlays";
import { Toast, ToastTitle, toast } from "@ui-sdk/react/toast";
import { HeatmapControls } from "@/components/heatmap-controls";
import { RouteList } from "@/components/route-list";
import { TripForm } from "@/components/trip-form";
import { ApiError, fetchPlan } from "@/lib/api";
import { formatEta } from "@/lib/geojson";
import { formatHourSummary, summarizeHour } from "@/lib/heatmap-summary";
import { LEVEL_COLORS, LEVEL_LABELS, LEVEL_ORDER } from "@/lib/risk";
import { jumpHour } from "@/lib/risk-strip";
import { hourTime, truckPosition } from "@/lib/truck";
import type { PlannedRoute, PlanRequest, PlanResponse } from "@/lib/types";

const RouteMap = dynamic(() => import("@/components/route-map").then((m) => m.RouteMap), { ssr: false });

const EMPTY_ROUTES: PlannedRoute[] = [];

const ROUTE_LEGEND = [
  { label: "Selected route", color: "#1d4ed8" },
  { label: "Recommended", color: "#15803d" },
  { label: "Other routes", color: "#6b7280" },
];

const PLAN_STEPS = [
  "Finding truck routes…",
  "Checking weather along each route…",
  "Scoring routes and risk…",
  "Building the weather grid…",
];

const PLAN_STEP_INTERVAL_MS = 8000;

const TRUCK_LEGEND = [
  { label: "Truck", background: "#111827", border: "#ffffff" },
  { label: "Truck resting", background: "#f59e0b", border: "#ffffff" },
  { label: "Break / rest stop", background: "#ffffff", border: "#f59e0b" },
];

export default function Home() {
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hour, setHour] = useState(0);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [busy, setBusy] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!busy) return;
    const id = setInterval(() => {
      setStepIndex((index) => Math.min(index + 1, PLAN_STEPS.length - 1));
    }, PLAN_STEP_INTERVAL_MS);
    return () => clearInterval(id);
  }, [busy]);

  const handlePlan = async (request: PlanRequest) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setStepIndex(0);
    setBusy(true);
    try {
      const result = await fetchPlan(request, controller.signal);
      setPlan(result);
      setSelectedId(result.recommendation.route_id ?? result.routes[0]?.id ?? null);
      setHour(0);
    } catch (caught) {
      if (controller.signal.aborted) return;
      toast.error(caught instanceof ApiError ? caught.message : "Could not plan the trip. Try again.");
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setBusy(false);
      }
    }
  };

  const routes = plan?.routes ?? EMPTY_ROUTES;
  const showEmpty = plan === null && !busy;

  const selectedRoute = useMemo(() => plan?.routes.find((route) => route.id === selectedId), [plan, selectedId]);
  const truck = useMemo(
    () => (plan && selectedRoute ? truckPosition(selectedRoute, hourTime(plan.heatmap.start, hour)) : null),
    [plan, selectedRoute, hour],
  );
  const summary = useMemo(() => (plan ? formatHourSummary(summarizeHour(plan.heatmap, hour)) : ""), [plan, hour]);
  const truckLabel = useMemo(() => {
    if (!truck || !selectedRoute) return null;
    const arrival = formatEta(selectedRoute.arrival);
    const status =
      truck.status === "not_departed"
        ? `Truck has not left yet · arrives ${arrival}`
        : truck.status === "arrived"
          ? `Truck arrived ${arrival}`
          : truck.status === "resting" && truck.stop
            ? `${truck.stop.kind === "rest" ? "10 h rest" : "30 min break"} at mile ${Math.round(truck.mile)} · driving again ${formatEta(truck.stop.end)}`
            : `Truck at mile ${Math.round(truck.mile)} of ${Math.round(truck.totalMiles)} · arrives ${arrival}`;
    return `${selectedRoute.label}: ${status}`;
  }, [truck, selectedRoute]);

  return (
    <div className="flex min-h-dvh flex-col bg-zinc-50 font-sans text-foreground md:h-dvh md:overflow-hidden dark:bg-black">
      <OverlayHost
        toast={{
          children: () => (
            <Toast>
              <ToastTitle />
            </Toast>
          ),
        }}
      />
      <header className="shrink-0 border-b border-foreground/10 bg-background px-6 py-3">
        <h1 className="text-xl font-semibold tracking-tight">Weather-aware truck routing</h1>
        <p className="text-sm text-foreground/70">Pick the safest of three truck routes by weather, load and travel time.</p>
      </header>
      <main className="flex min-h-0 flex-1 flex-col md:grid md:grid-cols-[380px_minmax(0,1fr)] md:gap-0">
        <aside className="flex w-full flex-col gap-6 bg-background p-5 md:min-h-0 md:overflow-y-auto md:border-r md:border-foreground/10">
          <TripForm busy={busy} onSubmit={handlePlan} />
          {plan && (
            <>
              <div className="flex flex-col gap-4 border-t border-foreground/10 pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Routes</h2>
                <RouteList
                  routes={plan.routes}
                  recommendation={plan.recommendation}
                  selectedId={selectedId ?? ""}
                  onSelect={setSelectedId}
                  onJumpToTime={(routeId, etaIso) => {
                    setSelectedId(routeId);
                    setHour(jumpHour(etaIso, plan.heatmap.start));
                  }}
                />
              </div>
              <div className="flex flex-col gap-4 border-t border-foreground/10 pt-4">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-foreground/70">Weather</h2>
                <HeatmapControls
                  hour={hour}
                  onHourChange={setHour}
                  showHeatmap={showHeatmap}
                  onShowHeatmapChange={setShowHeatmap}
                  startIso={plan.heatmap.start}
                  summary={summary}
                  truckLabel={truckLabel}
                />
              </div>
            </>
          )}
        </aside>
        <div className="order-first flex h-[50vh] min-w-0 flex-col p-4 md:order-none md:h-full md:min-h-0">
          <div className="relative h-full overflow-hidden rounded-xl border border-foreground/10">
            <RouteMap
              routes={routes}
              selectedId={selectedId}
              recommendedId={plan?.recommendation.route_id ?? null}
              heatmap={plan?.heatmap ?? null}
              hour={hour}
              showHeatmap={showHeatmap}
              truck={truck}
              onRouteSelect={setSelectedId}
            />
            {showEmpty && (
              <p className="absolute top-4 left-1/2 z-10 -translate-x-1/2 rounded-lg bg-background/90 px-4 py-2 text-sm text-foreground/70 shadow-md">
                Enter an origin, destination and departure to see route options.
              </p>
            )}
            <div className="absolute bottom-3 left-3 z-10 rounded-lg border border-foreground/10 bg-background p-3 text-xs shadow-md">
              <p className="mb-2 font-semibold">Risk level</p>
              <ul className="flex flex-col gap-1.5">
                {LEVEL_ORDER.map((level) => (
                  <li key={level} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: LEVEL_COLORS[level] }} />
                    {LEVEL_LABELS[level]}
                  </li>
                ))}
              </ul>
              <ul className="mt-2 flex flex-col gap-1.5 border-t border-foreground/10 pt-2">
                {ROUTE_LEGEND.map((item) => (
                  <li key={item.label} className="flex items-center gap-2">
                    <span className="h-[3px] w-4 rounded-full" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </li>
                ))}
              </ul>
              <ul className="mt-2 flex flex-col gap-1.5 border-t border-foreground/10 pt-2">
                {TRUCK_LEGEND.map((item) => (
                  <li key={item.label} className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full border-2" style={{ backgroundColor: item.background, borderColor: item.border }} />
                    {item.label}
                  </li>
                ))}
              </ul>
            </div>
            {busy && (
              <div role="status" aria-live="polite" className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-background/70 backdrop-blur-sm">
                <svg aria-hidden="true" className="size-8 animate-spin" viewBox="0 0 24 24" fill="none">
                  <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                  <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                </svg>
                <p className="text-sm font-medium">{PLAN_STEPS[stepIndex]}</p>
                <ol className="flex flex-col items-center gap-1 text-xs text-foreground/70">
                  {PLAN_STEPS.map((step, index) => (
                    <li key={step} className={index === stepIndex ? "font-semibold" : "opacity-60"}>
                      {step}
                    </li>
                  ))}
                </ol>
                <p className="text-xs opacity-70">This can take up to a minute.</p>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
