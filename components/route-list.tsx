"use client";

import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { formatEta } from "@/lib/geojson";
import type { PlannedRoute, Recommendation } from "@/lib/types";
import { RiskStrip } from "@/components/risk-strip";

export type RouteListProps = {
  routes: PlannedRoute[];
  recommendation: Recommendation;
  selectedId: string;
  onSelect: (id: string) => void;
  onJumpToTime: (routeId: string, etaIso: string) => void;
};

function formatDuration(seconds: number) {
  const totalMinutes = Math.round(seconds / 60);
  return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
}

export function RouteList({ routes, recommendation, selectedId, onSelect, onJumpToTime }: RouteListProps) {
  const showRecommended = !recommendation.do_not_drive;

  return (
    <section className="flex flex-col gap-3">
      {recommendation.do_not_drive ? (
        <div role="alert" className="rounded-lg border border-red-600 bg-red-50 p-3 text-red-800 dark:bg-red-950/40 dark:text-red-200">
          Do not drive: every route crosses a no-travel checkpoint. Delay departure.
        </div>
      ) : (
        <div className="rounded-lg border border-green-600 bg-green-50 p-3 dark:bg-green-950/40">
          <p className="font-semibold">Recommended: {recommendation.label}</p>
          <p className="text-sm">{recommendation.reason}</p>
        </div>
      )}
      <RadioGroup
        aria-label="Routes"
        className="flex flex-col gap-2"
        value={selectedId}
        onValueChange={(value) => {
          if (value) onSelect(value);
        }}
      >
        {routes.map((route) => (
          <label
            data-slot="card"
            key={route.id}
            className="flex cursor-pointer items-start gap-3 rounded-lg border border-l-4 p-3 has-[[data-checked]]:border-[#1d4ed8] has-[[data-checked]]:bg-blue-50 has-[[data-checked]]:ring-2 has-[[data-checked]]:ring-[#1d4ed8] dark:has-[[data-checked]]:bg-blue-950/40"
          >
            <Radio value={route.id} aria-label={route.label}>
              <RadioIndicator />
            </Radio>
            <span className="flex flex-1 flex-col gap-2">
              <span className="flex items-center gap-2">
                <span className="font-semibold">{route.label}</span>
                {showRecommended && route.id === recommendation.route_id && (
                  <span className="rounded-full bg-green-700 px-2 py-0.5 text-xs text-white">Recommended</span>
                )}
              </span>
              <span className="flex flex-col">
                <span className="text-sm">
                  {route.distance_miles.toFixed(1)} mi · {formatDuration(route.duration_s)} driving
                </span>
                <span className="text-xs opacity-70">
                  Arrives {formatEta(route.arrival)}
                  {route.stops.length > 0 &&
                    ` · incl. ${formatDuration(route.stops.reduce((total, stop) => total + (Date.parse(stop.end) - Date.parse(stop.start)) / 1000, 0))}`}
                </span>
              </span>
              <span className="grid grid-cols-3 gap-2">
                <span className="flex flex-col">
                  <span className="text-xs opacity-70">Severe</span>
                  <span className="text-sm font-medium">{route.score.severe_miles.toFixed(1)} mi</span>
                </span>
                <span className="flex flex-col">
                  <span className="text-xs opacity-70">High</span>
                  <span className="text-sm font-medium">{route.score.high_miles.toFixed(1)} mi</span>
                </span>
                <span className="flex flex-col">
                  <span className="text-xs opacity-70">Avg risk</span>
                  <span className="text-sm font-medium">{route.score.avg_risk.toFixed(2)}</span>
                </span>
              </span>
              <RiskStrip route={route} onJump={onJumpToTime} />
            </span>
          </label>
        ))}
      </RadioGroup>
    </section>
  );
}
