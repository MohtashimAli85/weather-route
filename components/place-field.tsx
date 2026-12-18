"use client"

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@ui-sdk/react/combobox"
import { Field, FieldLabel } from "@ui-sdk/react/field"
import { useEffect, useState } from "react"
import { searchPlaces } from "@/lib/api"
import type { Place } from "@/lib/types"

export type PlaceFieldProps = {
  label: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
};

const MIN_QUERY_LENGTH = 3;

export function PlaceField({ label, value, onChange }: PlaceFieldProps) {
  const [query, setQuery] = useState(value?.label ?? "");
  const [options, setOptions] = useState<Place[]>([]);

  const searchable = query.trim().length >= MIN_QUERY_LENGTH;

  useEffect(() => {
    if (!searchable) return;
    const controller = new AbortController();
    searchPlaces(query, controller.signal)
      .then(setOptions)
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setOptions([]);
      });
    return () => controller.abort();
  }, [query, searchable]);

  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Combobox
        filter={false}
        itemToLabel={(item: string) => item}
        value={value?.label ?? null}
        onValueChange={(next) => {
          onChange(options.find((place) => place.label === next) ?? null);
        }}
        query={query}
        onQueryChange={(next) => {
          setQuery(next);
          if (next === "") onChange(null);
        }}
      >
        <ComboboxInput className="h-10 w-full text-sm" />
        <ComboboxContent>
          <ComboboxEmpty>{searchable ? "No places found." : "Type at least 3 letters."}</ComboboxEmpty>
          <ComboboxList>
            {(searchable ? options : []).map((place) => (
              <ComboboxItem key={place.label} value={place.label} label={place.label}>
                {place.label}
              </ComboboxItem>
            ))}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <p className="text-xs opacity-70">Type at least 3 letters, then pick a result.</p>
    </Field>
  );
}
