"use client"

import { useSearchParams } from "next/navigation"
import { useCallback } from "react"

export type Parser<T> = {
  parse: (raw: string) => T | null
  serialize: (value: T) => string
  eq?: (a: T, b: T) => boolean
}

export type ParserWithDefault<T> = Parser<T> & { defaultValue: T }

export type ParserBuilder<T> = Parser<T> & { withDefault: (value: T) => ParserWithDefault<T> }

export function createParser<T>(parser: Parser<T>): ParserBuilder<T> {
  return {
    ...parser,
    withDefault: (defaultValue) => ({ ...parser, defaultValue }),
  }
}

export const parseAsString = createParser<string>({
  parse: (raw) => raw,
  serialize: (value) => value,
})

const toFiniteNumber = (raw: string): number | null => {
  if (raw.trim() === "") return null
  const value = Number(raw)
  return Number.isFinite(value) ? value : null
}

export const parseAsFloat = createParser<number>({
  parse: toFiniteNumber,
  serialize: (value) => String(value),
})

export function parseAsLiteral<const T extends readonly (string | number)[]>(values: T) {
  return createParser<T[number]>({
    parse: (raw) => values.find((value) => String(value) === raw) ?? null,
    serialize: (value) => String(value),
  })
}

const isEqual = <T>(parser: Parser<T>, a: T, b: T) => (parser.eq ? parser.eq(a, b) : a === b)

export function readQueryValue<T>(params: URLSearchParams, key: string, parser: Parser<T>): T | null {
  const raw = params.get(key)
  return raw === null ? null : parser.parse(raw)
}

export function writeQueryValue<T>(
  search: string,
  key: string,
  value: T | null,
  parser: Parser<T> & Partial<{ defaultValue: T }>,
): string {
  const params = new URLSearchParams(search)
  const isDefault =
    "defaultValue" in parser && value !== null && isEqual(parser, value, parser.defaultValue as T)
  if (value === null || isDefault) {
    params.delete(key)
  } else {
    params.set(key, parser.serialize(value))
  }
  return params.toString()
}

export function useQueryState<T>(key: string, parser: ParserWithDefault<T>): [T, (value: T | null) => void]
export function useQueryState<T>(key: string, parser: Parser<T>): [T | null, (value: T | null) => void]
export function useQueryState<T>(
  key: string,
  parser: Parser<T> & Partial<{ defaultValue: T }>,
): [T | null, (value: T | null) => void] {
  const searchParams = useSearchParams()
  const parsed = readQueryValue(searchParams, key, parser)
  const value = parsed ?? ("defaultValue" in parser ? (parser.defaultValue as T) : null)

  const setValue = useCallback(
    (next: T | null) => {
      const qs = writeQueryValue(window.location.search, key, next, parser)
      window.history.replaceState(null, "", qs ? `${window.location.pathname}?${qs}` : window.location.pathname)
    },
    [key, parser],
  )

  return [value, setValue]
}
