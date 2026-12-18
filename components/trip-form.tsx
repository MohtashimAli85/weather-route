"use client"

import { Button } from "@ui-sdk/react/button"
import {
  DatePicker,
  DatePickerContent,
  DatePickerInput,
  DatePickerTrigger,
  CalendarDay,
  CalendarGrid,
  CalendarHeading,
  CalendarNext,
  CalendarPrevious,
  CalendarWeekday,
  CalendarWeekdays,
  CalendarWeeks,
} from "@ui-sdk/react/date-picker"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input"
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control"
import { TimeInput } from "@ui-sdk/react/time-input"
import { Suspense, type FormEvent } from "react"
import { PlaceField } from "@/components/place-field"
import { createParser, parseAsFloat, parseAsLiteral, useQueryState } from "@/lib/query-state"
import type { Interval, PlanRequest, Place } from "@/lib/types"

export type TripFormProps = {
  busy: boolean;
  onSubmit: (request: PlanRequest) => void;
};

const INTERVALS: Interval[] = [10, 25, 50];

const toCoords = (place: Place) => `${place.lat},${place.lon}`;

const toNumber = (raw: string) => (raw.trim() === "" ? NaN : Number(raw));

const placeParser = createParser<Place>({
  parse: (raw) => {
    const first = raw.indexOf(",");
    const second = first === -1 ? -1 : raw.indexOf(",", first + 1);
    if (second === -1) return null;
    const lat = toNumber(raw.slice(0, first));
    const lon = toNumber(raw.slice(first + 1, second));
    const label = raw.slice(second + 1);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) return null;
    if (!Number.isFinite(lon) || lon < -180 || lon > 180) return null;
    if (label.trim() === "") return null;
    return { label, lat, lon };
  },
  serialize: (place) => `${place.lat},${place.lon},${place.label}`,
  eq: (a, b) => a.lat === b.lat && a.lon === b.lon && a.label === b.label,
});

const dateParser = createParser<string>({
  parse: (raw) => (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : null),
  serialize: (value) => value,
});

const timeParser = createParser<string>({
  parse: (raw) => (/^\d{2}:\d{2}$/.test(raw) ? raw : null),
  serialize: (value) => value,
});

const loadParser = createParser<number>({
  parse: (raw) => {
    const value = parseAsFloat.parse(raw);
    return value !== null && value >= 0 ? value : null;
  },
  serialize: parseAsFloat.serialize,
}).withDefault(35000);

const intervalParser = parseAsLiteral([10, 25, 50] as const).withDefault(25);

const toLocalDate = (date: Date) => {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

function TripFormContent({ busy, onSubmit }: TripFormProps) {
  const now = new Date();
  const today = toLocalDate(now);
  const [origin, setOrigin] = useQueryState("from", placeParser);
  const [destination, setDestination] = useQueryState("to", placeParser);
  const [departureDate, setDepartureDate] = useQueryState("date", dateParser);
  const [departureTime, setDepartureTime] = useQueryState("time", timeParser);
  const [load, setLoad] = useQueryState("load", loadParser);
  const [intervalMiles, setIntervalMiles] = useQueryState("every", intervalParser);

  const departure = departureDate && departureTime ? `${departureDate}T${departureTime}` : "";
  const isFuture = departure !== "" && new Date(departure).getTime() > now.getTime();
  const isPastTime = departure !== "" && !isFuture;
  const canSubmit = !busy && origin !== null && destination !== null && isFuture && load > 0;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!origin || !destination || !canSubmit) return;
    onSubmit({
      origin: toCoords(origin),
      destination: toCoords(destination),
      departure: new Date(departure).toISOString(),
      load_lb: load,
      interval_miles: intervalMiles,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <PlaceField label="Origin" value={origin} onChange={setOrigin} />
      <PlaceField label="Destination" value={destination} onChange={setDestination} />
      <Field>
        <FieldLabel>Departure</FieldLabel>
        <Suspense fallback={<div className="h-10" />}>
          <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2">
              <DatePicker
                className="w-full min-w-0"
                required
                min={today}
                value={departureDate}
                onValueChange={(value) => setDepartureDate(typeof value === "string" ? value : null)}
              >
                <div data-slot="row">
                  <DatePickerInput
                    aria-label="Departure date"
                    className="h-10 w-full min-w-0 ps-3 pe-10 text-sm"
                  />
                  <DatePickerTrigger
                    aria-label="Pick date"
                    data-variant="ghost"
                  >
                    <svg
                      aria-hidden="true"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="3" y="4" width="18" height="18" rx="2" />
                      <path d="M16 2v4M8 2v4M3 10h18" />
                    </svg>
                  </DatePickerTrigger>
                </div>
                <DatePickerContent>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <CalendarPrevious data-variant="ghost" aria-label="Previous month">
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M15 18l-6-6 6-6" />
                      </svg>
                    </CalendarPrevious>
                    <CalendarHeading />
                    <CalendarNext data-variant="ghost" aria-label="Next month">
                      <svg
                        aria-hidden="true"
                        width="16"
                        height="16"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M9 18l6-6-6-6" />
                      </svg>
                    </CalendarNext>
                  </div>
                  <CalendarGrid>
                    <CalendarWeekdays>
                      {(index) => <CalendarWeekday index={index} />}
                    </CalendarWeekdays>
                    <CalendarWeeks>
                      {(cell) => <CalendarDay value={cell.date} />}
                    </CalendarWeeks>
                  </CalendarGrid>
                </DatePickerContent>
              </DatePicker>
            <TimeInput
              aria-label="Departure time"
              hourCycle={24}
              required
              className="h-10 w-full text-sm"
              value={departureTime}
              onValueChange={(value) => setDepartureTime(value)}
            />
          </div>
        </Suspense>
        {isPastTime && (
          <p className="text-sm text-red-600">Choose a time later than now.</p>
        )}
      </Field>
      <Field>
        <FieldLabel>Load (lb)</FieldLabel>
        <NumberInput value={load} min={1} onValueChange={(value) => setLoad(value ?? 0)}>
          <NumberInputGroup>
            <NumberInputControl className="h-10 w-full px-3 text-sm" />
          </NumberInputGroup>
        </NumberInput>
      </Field>
      <SegmentedControl
        className="rounded-md bg-black/5 dark:bg-white/10 p-1"
        aria-label="Checkpoint interval"
        value={String(intervalMiles)}
        onValueChange={(value) => setIntervalMiles(Number(value) as Interval)}
      >
        <SegmentedControlIndicator />
        {INTERVALS.map((miles) => (
          <SegmentedControlItem
            key={miles}
            value={String(miles)}
            className="text-sm py-1.5 text-center data-checked:bg-background data-checked:shadow-sm"
          >
            {`${miles} mi`}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
      <Button
        type="submit"
        disabled={!canSubmit}
        focusableWhenDisabled
        aria-busy={busy}
        className={`inline-flex items-center justify-center gap-2 h-11 w-full rounded-md font-semibold bg-blue-700 text-white hover:bg-blue-800 ${busy ? "cursor-wait" : "data-disabled:opacity-50 data-disabled:cursor-not-allowed"}`}
      >
        {busy ? (
          <>
            <svg aria-hidden="true" className="size-4 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
              <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
            </svg>
            Planning route…
          </>
        ) : (
          "Plan trip"
        )}
      </Button>
    </form>
  );
}

export function TripForm(props: TripFormProps) {
  return (
    <Suspense fallback={<div className="h-96" />}>
      <TripFormContent {...props} />
    </Suspense>
  );
}
