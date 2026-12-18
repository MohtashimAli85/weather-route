"use client"

import { Field, FieldLabel } from "@ui-sdk/react/field"
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider"
import { Switch, SwitchThumb } from "@ui-sdk/react/switch"

export type HeatmapControlsProps = {
  hour: number;
  onHourChange: (hour: number) => void;
  showHeatmap: boolean;
  onShowHeatmapChange: (show: boolean) => void;
  startIso: string | null;
  summary: string;
  truckLabel: string | null;
};

const HOUR_MS = 60 * 60 * 1000;

function formatHour(hour: number, startIso: string | null) {
  if (startIso === null) return `Hour +${hour}`;
  const time = new Date(new Date(startIso).getTime() + hour * HOUR_MS);
  const label = time.toLocaleString("en-US", { weekday: "short", hour: "numeric", minute: "2-digit" });
  return `${label} (+${hour} h)`;
}

export function HeatmapControls({ hour, onHourChange, showHeatmap, onShowHeatmapChange, startIso, summary, truckLabel }: HeatmapControlsProps) {
  return (
    <div className="flex flex-col gap-2">
      <Field>
        <div className="flex items-center justify-between gap-2">
          <FieldLabel>Forecast hour</FieldLabel>
          <span className="text-sm font-medium">{formatHour(hour, startIso)}</span>
        </div>
        <Slider className="w-full" value={hour} onValueChange={(value) => onHourChange(value)} min={0} max={47} step={1}>
          <SliderControl>
            <SliderTrack className="bg-foreground/15">
              <SliderIndicator className="bg-blue-600" />
              <SliderThumb aria-label="Forecast hour" className="border-2 border-blue-600 bg-white" />
            </SliderTrack>
          </SliderControl>
        </Slider>
      </Field>
      <div aria-live="polite" className="flex flex-col gap-1">
        <p className="text-xs opacity-80">{summary}</p>
        {truckLabel !== null && <p className="text-xs opacity-80">{truckLabel}</p>}
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        Show weather heatmap
        <Switch
          checked={showHeatmap}
          onCheckedChange={(checked) => onShowHeatmapChange(checked)}
          className="data-checked:border-blue-600 data-checked:bg-blue-600"
        >
          <SwitchThumb />
        </Switch>
      </label>
    </div>
  );
}
