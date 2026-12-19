"use client";

import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { formatEta } from "@/lib/geojson";
import { LEVEL_COLORS, LEVEL_LABELS } from "@/lib/risk";
import { riskStrip, type RiskSegment } from "@/lib/risk-strip";
import type { PlannedRoute } from "@/lib/types";

export type RiskStripProps = { route: PlannedRoute; onJump: (routeId: string, etaIso: string) => void };

export function segmentLabel(segment: RiskSegment): string {
  const firstMile = Math.round(segment.firstMile);
  const lastMile = Math.round(segment.lastMile);
  const miles = firstMile === lastMile ? `Mile ${firstMile}` : `Mile ${firstMile}–${lastMile}`;
  const { kind, value } = segment.factor;
  const factor =
    kind === "wind" ? `wind ${Math.round(value)} mph` : kind === "rain" ? `rain ${value.toFixed(2)} in/hr` : `snow ${value.toFixed(1)} in/hr`;
  const time =
    segment.firstEta === segment.lastEta
      ? formatEta(segment.firstEta)
      : `${formatEta(segment.firstEta)}–${formatEta(segment.lastEta)}`;
  return [miles, LEVEL_LABELS[segment.level], factor, time].join(" · ");
}

export function RiskStrip({ route, onJump }: RiskStripProps) {
  const { segments, stops } = riskStrip(route);
  if (segments.length === 0) return null;

  return (
    <span className="relative flex h-2.5 w-full overflow-hidden rounded-full">
      {segments.map((segment) => {
        const label = segmentLabel(segment);
        return (
          <Tooltip key={`${segment.firstMile}-${segment.firstEta}`} type="label">
            <TooltipTrigger
              type="button"
              aria-label={label}
              className="h-full cursor-pointer rounded-none border-0 p-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[#1d4ed8]"
              style={{ width: `${segment.width * 100}%`, backgroundColor: LEVEL_COLORS[segment.level] }}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onJump(route.id, segment.firstEta);
              }}
            />
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        );
      })}
      {stops.map((stop) => (
        <span
          key={`${stop.kind}-${stop.fraction}`}
          aria-hidden="true"
          data-kind={stop.kind}
          className={`pointer-events-none absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
            stop.kind === "rest" ? "border-white bg-[#f59e0b]" : "border-[#f59e0b] bg-white"
          }`}
          style={{ left: `${stop.fraction * 100}%` }}
        />
      ))}
    </span>
  );
}
