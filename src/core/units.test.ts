import { describe, expect, it } from "vitest";
import {
  EXACT_FACTORS,
  PRECISION_DIMENSIONS,
  PRECISION_PERCENT,
  PRECISION_RATES,
  areaToM2,
  checkRange,
  liquidToL,
  lengthToM,
  massToKg,
  parseCountInput,
  parseUserNumber,
  ratePerAreaToKgPerM2,
} from "./units";
import { fromDecimalString, fromInt, toDecimalString } from "./rational";

describe("parseCountInput (v3 stage 2: strict counter validation)", () => {
  it("accepts whole numbers within range, including zero", () => {
    expect(parseCountInput("0", 0, 100000)).toEqual({ ok: true, value: 0 });
    expect(parseCountInput("12", 0, 100000)).toEqual({ ok: true, value: 12 });
    expect(parseCountInput(" 12 ", 0, 100000)).toEqual({ ok: true, value: 12 });
  });

  it("rejects garbage, exponents and spaces (no silent 0)", () => {
    expect(parseCountInput("abc", 0, 100000)).toEqual({
      ok: false,
      error: { code: "NOT_A_NUMBER", message: "value is not a number" },
    });
    expect(parseCountInput("1e3", 0, 100000).ok).toBe(false);
    expect(parseCountInput("", 0, 100000).ok).toBe(false);
    expect(parseCountInput(" ", 0, 100000).ok).toBe(false);
  });

  it("rejects negatives and decimals", () => {
    expect(parseCountInput("-5", 0, 100000)).toEqual({
      ok: false,
      error: { code: "NEGATIVE", message: "negative counts are not accepted" },
    });
    expect(parseCountInput("2.5", 0, 100000)).toEqual({
      ok: false,
      error: { code: "NOT_AN_INTEGER", message: "a whole number is required" },
    });
  });

  it("enforces the range on both ends", () => {
    expect(parseCountInput("100001", 0, 100000).ok).toBe(false);
    expect(parseCountInput("100000", 0, 100000)).toEqual({ ok: true, value: 100000 });
    expect(parseCountInput("0", 1, 30).ok).toBe(false);
    expect(parseCountInput("30", 1, 30)).toEqual({ ok: true, value: 30 });
    expect(parseCountInput("31", 1, 30).ok).toBe(false);
  });
});

describe("N-01 exact conversion factors", () => {
  it("carries the literal factor table", () => {
    expect(EXACT_FACTORS.IN_M).toBe("0.0254");
    expect(EXACT_FACTORS.FT_M).toBe("0.3048");
    expect(EXACT_FACTORS.FT2_M2).toBe("0.09290304");
    expect(EXACT_FACTORS.FT3_M3).toBe("0.028316846592");
    expect(EXACT_FACTORS.LB_KG).toBe("0.45359237");
    expect(EXACT_FACTORS.USGAL_L).toBe("3.785411784");
  });

  it("converts 1 ft to exactly 0.3048 m", () => {
    expect(toDecimalString(lengthToM(fromInt(1n), "ft").si)).toBe("0.3048");
  });

  it("converts 100 sq ft to exactly 9.290304 m²", () => {
    expect(toDecimalString(areaToM2(fromInt(100n), "ft2").si)).toBe("9.290304");
  });

  it("converts 50 lb to exactly 22.6796185 kg", () => {
    expect(toDecimalString(massToKg(fromInt(50n), "lb").si)).toBe("22.6796185");
  });

  it("converts 1 US gal to exactly 3.785411784 L", () => {
    expect(toDecimalString(liquidToL(fromInt(1n), "usGal").si)).toBe("3.785411784");
  });

  it("converts compound rates exactly; a repeating decimal stays a rational (N-01)", () => {
    // 1.5 kg per sq ft → kg per m²: 1.5 / 0.09290304 = 781250/48387, repeating.
    const q = ratePerAreaToKgPerM2(fromDecimalString("1.5"), "kg", "ft2");
    expect(q.si.n).toBe(781250n);
    expect(q.si.d).toBe(48387n);
    // No decimal string may be invented for it — the ExactQty form carries it.
    expect(() => toDecimalString(q.si)).toThrow(/REPEATING_DECIMAL/);
    expect(q.exact).toEqual({ num: "781250", den: "48387" });
  });
});

describe("user numeric input (N-01)", () => {
  it("accepts a plain decimal with edge spaces trimmed", () => {
    const r = parseUserNumber(" 2.5 ", PRECISION_DIMENSIONS);
    expect(r.ok && toDecimalString(r.value)).toBe("2.5");
  });

  it("rejects empty input distinctly from zero", () => {
    const r = parseUserNumber("", PRECISION_DIMENSIONS);
    expect(!r.ok && r.error.code).toBe("EMPTY");
  });

  it("rejects NaN, Infinity, plus signs and exponents", () => {
    for (const bad of ["NaN", "Infinity", "+1", "1e3", "1E3", "0x10"]) {
      const r = parseUserNumber(bad, PRECISION_DIMENSIONS);
      expect(!r.ok, `expected rejection of ${bad}`).toBe(true);
    }
  });

  it("rejects a second separator and group separators", () => {
    expect(!parseUserNumber("1.2.3", PRECISION_DIMENSIONS).ok).toBe(true);
    const comma = parseUserNumber("1,234", PRECISION_DIMENSIONS);
    expect(!comma.ok && comma.error.code).toBe("GROUP_SEPARATOR");
  });

  it("rejects a missing leading zero", () => {
    const r = parseUserNumber(".5", PRECISION_DIMENSIONS);
    expect(!r.ok && r.error.code).toBe("MISSING_LEADING_ZERO");
  });

  it("rejects precision above the field kind (N-01)", () => {
    const dims = parseUserNumber("1.2345", PRECISION_DIMENSIONS);
    expect(!dims.ok && dims.error.code).toBe("EXCESS_PRECISION");

    const dimsOk = parseUserNumber("1.234", PRECISION_DIMENSIONS);
    expect(dimsOk.ok).toBe(true);

    const rate = parseUserNumber("1.234567", PRECISION_RATES);
    expect(rate.ok).toBe(true);
    const rateToo = parseUserNumber("1.2345678", PRECISION_RATES);
    expect(!rateToo.ok && rateToo.error.code).toBe("EXCESS_PRECISION");

    const pct = parseUserNumber("12.345", PRECISION_PERCENT);
    expect(!pct.ok && pct.error.code).toBe("EXCESS_PRECISION");
  });
});

describe("N-03 range checks", () => {
  it("room dimensions must be > 0 and <= 1000 m", () => {
    expect(checkRange(fromDecimalString("0.001"), fromInt(1000n), false, "dim").ok).toBe(true);
    expect(checkRange(fromInt(1000n), fromInt(1000n), false, "dim").ok).toBe(true);
    expect(checkRange(fromDecimalString("1000.001"), fromInt(1000n), false, "dim").ok).toBe(false);
    expect(checkRange(fromInt(0n), fromInt(1000n), false, "dim").ok).toBe(false);
  });

  it("reserve percent allows zero", () => {
    expect(checkRange(fromInt(0n), fromInt(100n), true, "reserve").ok).toBe(true);
  });
});
