/**
 * Quote-form parser tests — the adapted donor quote-form/quote-form-fields
 * checks (TZ §13.2, DEC-07). English/USD examples keep their meaning;
 * format-locale coverage (ru-RU/pl-PL/uk-UA) and the N-01 rules are added.
 * An empty field is NOT 0 (§3) — it parses as EMPTY, never as a zero amount.
 */

import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  decimalSeparator,
  isBlankRow,
  parseMoneyToMinor,
  parsePercentExact,
  parseQuantityExact,
  todayIso,
} from "./quote-form";
import { toDecimalString } from "./rational";

describe("decimalSeparator (N-01, I18N-01)", () => {
  it("uses a dot for en-US and a comma for uk/ru/pl", () => {
    expect(decimalSeparator("en-US")).toBe(".");
    expect(decimalSeparator("ru-RU")).toBe(",");
    expect(decimalSeparator("uk-UA")).toBe(",");
    expect(decimalSeparator("pl-PL")).toBe(",");
  });
});

describe("parseMoneyToMinor (§13.2: replaces parseDollarsToMinorUnits)", () => {
  it("keeps the donor USD examples: '12.5' → 1250¢, '$12.50' shape without the symbol", () => {
    expect(parseMoneyToMinor("12.5", "en-US", 2)).toEqual({ ok: true, minor: 1250n });
    expect(parseMoneyToMinor("0.01", "en-US", 2)).toEqual({ ok: true, minor: 1n });
  });

  it("rounds half-up only on exact minor-digit values (12.5 → 1250)", () => {
    expect(parseMoneyToMinor("12.5", "en-US", 2)).toEqual({ ok: true, minor: 1250n });
  });

  it("accepts the comma separator in ru-RU and pl-PL (I18N-T01: 2,65 accepted)", () => {
    expect(parseMoneyToMinor("2650,50", "ru-RU", 2)).toEqual({ ok: true, minor: 265050n });
    expect(parseMoneyToMinor("12,5", "pl-PL", 2)).toEqual({ ok: true, minor: 1250n });
    expect(parseMoneyToMinor("2650,50", "uk-UA", 2)).toEqual({ ok: true, minor: 265050n });
  });

  it("rejects a dot in a comma locale and a comma in a dot locale (N-01)", () => {
    expect(parseMoneyToMinor("12.5", "ru-RU", 2)).toEqual({ ok: false, code: "GROUP_SEPARATOR" });
    expect(parseMoneyToMinor("1,5", "en-US", 2)).toEqual({ ok: false, code: "GROUP_SEPARATOR" });
  });

  it("rejects group separators and exponents (N-01: no 1e3, no 1 000)", () => {
    expect(parseMoneyToMinor("1 000", "en-US", 2)).toEqual({ ok: false, code: "FORBIDDEN_CHARS" });
    expect(parseMoneyToMinor("1e3", "en-US", 2)).toEqual({ ok: false, code: "FORBIDDEN_CHARS" });
    expect(parseMoneyToMinor("1,000.50", "en-US", 2)).toEqual({ ok: false, code: "GROUP_SEPARATOR" });
  });

  it("caps precision at the ISO-4217 minor digits of the currency (2 for all four)", () => {
    expect(parseMoneyToMinor("12.505", "en-US", 2)).toEqual({ ok: false, code: "EXCESS_PRECISION" });
    expect(parseMoneyToMinor("12.5055", "en-US", 2)).toEqual({ ok: false, code: "EXCESS_PRECISION" });
  });

  it("an empty field is NOT 0 (§3): EMPTY, and the caller shows an issue", () => {
    expect(parseMoneyToMinor("", "en-US", 2)).toEqual({ ok: false, code: "EMPTY" });
    expect(parseMoneyToMinor("  ", "en-US", 2)).toEqual({ ok: false, code: "EMPTY" });
  });

  it("rejects negative amounts", () => {
    expect(parseMoneyToMinor("-5", "en-US", 2)).toEqual({ ok: false, code: "FORBIDDEN_CHARS" });
  });

  it("rejects a leading-dot value (N-01: leading zero required)", () => {
    expect(parseMoneyToMinor(".5", "en-US", 2)).toEqual({ ok: false, code: "MISSING_LEADING_ZERO" });
  });
});

describe("parseQuantityExact (§3: exact quantity, 3 decimals)", () => {
  it("parses the donor examples: '2', '0.5', '0.125'", () => {
    expect(parseQuantityExact("2", "en-US")).toEqual({ ok: true, value: { n: 2n, d: 1n } });
    expect(parseQuantityExact("0.5", "en-US").ok).toBe(true);
    expect(parseQuantityExact("0.125", "en-US").ok).toBe(true);
  });

  it("returns an exact rational, not a float (0.1 stays exact)", () => {
    const r = parseQuantityExact("0.1", "en-US");
    expect(r.ok && toDecimalString(r.value)).toBe("0.1");
  });

  it("accepts the comma in metric locales", () => {
    const r = parseQuantityExact("2,55", "ru-RU");
    expect(r.ok && toDecimalString(r.value)).toBe("2.55");
  });

  it("rejects more than 3 decimals (N-01 precision cap)", () => {
    expect(parseQuantityExact("0.1234", "en-US")).toEqual({ ok: false, code: "EXCESS_PRECISION" });
  });

  it("an empty field is not a zero quantity", () => {
    expect(parseQuantityExact("", "en-US")).toEqual({ ok: false, code: "EMPTY" });
  });

  it("rejects negative quantities", () => {
    expect(parseQuantityExact("-1", "en-US")).toEqual({ ok: false, code: "FORBIDDEN_CHARS" });
  });
});

describe("parsePercentExact (N-01/N-03: 0..100, 2 decimals)", () => {
  it("parses 0, 8.25, 100", () => {
    expect(parsePercentExact("0", "en-US")).toEqual({ ok: true, value: { n: 0n, d: 1n } });
    expect(parsePercentExact("8.25", "en-US").ok).toBe(true);
    expect(parsePercentExact("100", "en-US").ok).toBe(true);
  });

  it("rejects above 100 and negatives", () => {
    expect(parsePercentExact("100.01", "en-US")).toEqual({ ok: false, code: "RANGE" });
    expect(parsePercentExact("-1", "en-US")).toEqual({ ok: false, code: "FORBIDDEN_CHARS" });
  });

  it("rejects more than 2 decimals", () => {
    expect(parsePercentExact("8.255", "en-US")).toEqual({ ok: false, code: "EXCESS_PRECISION" });
  });
});

describe("isBlankRow (§6.4: blank rows skipped; empty price ≠ 0)", () => {
  it("a row blank in both name and price is blank", () => {
    expect(isBlankRow("", "")).toBe(true);
    expect(isBlankRow("  ", "  ")).toBe(true);
  });

  it("a name without a price is NOT blank — the price is missing, not zero", () => {
    expect(isBlankRow("Tile", "")).toBe(false);
  });

  it("a price without a name is NOT blank", () => {
    expect(isBlankRow("", "12.50")).toBe(false);
  });
});

describe("todayIso / addDaysIso (calendar dates without UTC shift)", () => {
  it("returns a YYYY-MM-DD string", () => {
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("adds days across a month boundary in local time", () => {
    expect(addDaysIso("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDaysIso("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysIso("2026-03-01", -1)).toBe("2026-02-28");
  });
});
