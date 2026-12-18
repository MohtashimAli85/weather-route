import { describe, expect, it } from "vitest"
import {
  createParser,
  parseAsFloat,
  parseAsLiteral,
  parseAsString,
  readQueryValue,
  writeQueryValue,
} from "@/lib/query-state"

describe("parseAsString", () => {
  it("returns the raw string", () => {
    expect(parseAsString.parse("abc")).toBe("abc")
    expect(parseAsString.serialize("abc")).toBe("abc")
  })
})

describe("parseAsFloat", () => {
  it("parses finite numbers", () => {
    expect(parseAsFloat.parse("35000")).toBe(35000)
    expect(parseAsFloat.parse("-2.5")).toBe(-2.5)
    expect(parseAsFloat.serialize(40000)).toBe("40000")
  })

  it("rejects blank, non-numeric and non-finite input", () => {
    expect(parseAsFloat.parse("")).toBeNull()
    expect(parseAsFloat.parse("   ")).toBeNull()
    expect(parseAsFloat.parse("abc")).toBeNull()
    expect(parseAsFloat.parse("Infinity")).toBeNull()
    expect(parseAsFloat.parse("NaN")).toBeNull()
  })
})

describe("parseAsLiteral", () => {
  const interval = parseAsLiteral([10, 25, 50] as const)

  it("returns the matching literal value", () => {
    const value: 10 | 25 | 50 | null = interval.parse("50")
    expect(value).toBe(50)
    expect(interval.serialize(10)).toBe("10")
  })

  it("rejects values outside the literal list", () => {
    expect(interval.parse("30")).toBeNull()
    expect(interval.parse("abc")).toBeNull()
    expect(interval.parse("")).toBeNull()
  })

  it("matches string literals exactly", () => {
    const mode = parseAsLiteral(["low", "high"] as const)
    expect(mode.parse("high")).toBe("high")
    expect(mode.parse("High")).toBeNull()
  })
})

describe("createParser withDefault", () => {
  it("carries the default value and keeps the parser behaviour", () => {
    const load = parseAsFloat.withDefault(35000)
    expect(load.defaultValue).toBe(35000)
    expect(load.parse("40000")).toBe(40000)
    expect(load.serialize(40000)).toBe("40000")
  })

  it("keeps a custom eq function", () => {
    const point = createParser({
      parse: (raw: string) => (raw === "" ? null : raw),
      serialize: (value: string) => value,
      eq: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
    })
    expect(point.withDefault("x").eq?.("A", "a")).toBe(true)
  })
})

describe("readQueryValue", () => {
  it("parses the value for the key", () => {
    const params = new URLSearchParams("load=40000")
    expect(readQueryValue(params, "load", parseAsFloat)).toBe(40000)
  })

  it("returns null when the key is missing or invalid", () => {
    expect(readQueryValue(new URLSearchParams(""), "load", parseAsFloat)).toBeNull()
    expect(readQueryValue(new URLSearchParams("load=abc"), "load", parseAsFloat)).toBeNull()
  })
})

describe("writeQueryValue", () => {
  it("sets a value on an empty query", () => {
    expect(writeQueryValue("", "load", 40000, parseAsFloat)).toBe("load=40000")
  })

  it("replaces an existing value", () => {
    expect(writeQueryValue("?load=40000", "load", 50000, parseAsFloat)).toBe("load=50000")
  })

  it("deletes the key when the value is null", () => {
    expect(writeQueryValue("?load=40000", "load", null, parseAsFloat)).toBe("")
  })

  it("deletes the key when the value equals the default", () => {
    const load = parseAsFloat.withDefault(35000)
    expect(writeQueryValue("?load=40000", "load", 35000, load)).toBe("")
  })

  it("keeps the value when it differs from the default", () => {
    const load = parseAsFloat.withDefault(35000)
    expect(writeQueryValue("", "load", 40000, load)).toBe("load=40000")
  })

  it("uses the custom eq when comparing against the default", () => {
    const point = createParser({
      parse: (raw: string) => raw,
      serialize: (value: string) => value,
      eq: (a: string, b: string) => a.toLowerCase() === b.toLowerCase(),
    }).withDefault("home")
    expect(writeQueryValue("?p=home", "p", "HOME", point)).toBe("")
  })

  it("keeps other keys untouched", () => {
    expect(writeQueryValue("?from=a&load=40000", "to", "b", parseAsString)).toBe("from=a&load=40000&to=b")
    expect(writeQueryValue("?from=a&load=40000", "load", null, parseAsFloat)).toBe("from=a")
  })
})
