/**
 * Tax engine tests (TZ §6.2, §12): FIN-T07-US, the mode/rate distinctions
 * (NONE vs explicit 0% vs missing rate), the INCLUSIVE references of
 * REG-T-UA / REG-T-PL and the Russia 20% test configuration of REG-T-RU.
 * All monetary expectations are exact minor-unit equalities.
 */

import { describe, expect, it } from "vitest";
import { calculatePlaster, summarizeEstimate, type EstimateLine } from "./calc";
import { applyTax, TAX_NONE } from "./tax";
import { fromDecimalString, fromInt, div, mul, type Rat } from "./rational";
import { RAT_FACTORS } from "./units";

/** PL-T04-US core input: A=160 sq ft, one layer 0.25 in, 8 lb/(sq ft·in). */
function plT04UsLines(): readonly EstimateLine[] {
  const r = calculatePlaster({
    areaM2: mul(fromInt(160n), RAT_FACTORS.ft2ToM2),
    layerMm: div(mul(fromInt(254n), fromInt(1n)), fromInt(40n)), // exactly 0.25 in
    layerCount: 1,
    qKgPerM2PerMm: div(
      mul(fromInt(8n), RAT_FACTORS.lbToKg),
      div(mul(RAT_FACTORS.ft2ToM2, fromInt(254n)), fromInt(10n)),
    ),
    bagKg: mul(fromInt(50n), RAT_FACTORS.lbToKg),
    bagPriceMinor: fromInt(2550n), // $25.50
    reservePct: fromInt(10n),
    laborRatePerM2Minor: div(fromInt(325n), RAT_FACTORS.ft2ToM2), // $3.25/sq ft
    laborCoef: fromInt(1n),
  });
  expect(r.errors).toHaveLength(0);
  return r.lines;
}

function spec(mode: "NONE" | "EXCLUSIVE" | "INCLUSIVE", rate: string | null, type: "SALES_TAX" | "VAT" = "SALES_TAX") {
  return { type, mode, ratePct: rate === null ? null : fromDecimalString(rate) };
}

describe("FIN-T07-US: PL-T04-US with EXCLUSIVE sales tax 8.25%", () => {
  const lines = plT04UsLines();

  it("pre-tax total is $724.00", () => {
    const s = summarizeEstimate(lines, { uplift: { mode: "NONE", percent: fromInt(0n) }, discount: { mode: "NONE", value: fromInt(0n) } });
    expect(s.docNetMinor).toBe(72400n); // $204.00 material + $520.00 labor
  });

  it("tax $59.73, total $783.73", () => {
    const s = summarizeEstimate(lines, {
      uplift: { mode: "NONE", percent: fromInt(0n) },
      discount: { mode: "NONE", value: fromInt(0n) },
      tax: spec("EXCLUSIVE", "8.25"),
    });
    expect(s.taxMode).toBe("EXCLUSIVE");
    expect(s.taxTotalMinor).toBe(5973n);
    expect(s.totalMinor).toBe(78373n);
  });

  it("per-line tax decomposition sums exactly to the tax total", () => {
    const weighted = lines
      .filter((l) => l.amountMinor !== null)
      .map((l) => ({ id: l.slotKey, weight: { n: l.amountMinor ?? 0n, d: 1n } }));
    const tax = applyTax(weighted, spec("EXCLUSIVE", "8.25"));
    const sum = [...tax.perLine.values()].reduce((a, b) => a + b, 0n);
    expect(tax.taxTotalMinor).toBe(5973n);
    expect(sum).toBe(5973n);
  });
});

describe("mode and rate distinctions (REG-T-US)", () => {
  const weighted = [{ id: "a", weight: { n: 10000n, d: 1n } }];

  it("NONE produces zero tax and no per-line amounts", () => {
    const tax = applyTax(weighted, TAX_NONE);
    expect(tax.mode).toBe("NONE");
    expect(tax.taxTotalMinor).toBe(0n);
    expect(tax.perLine.get("a")).toBe(0n);
  });

  it("an explicit 0% produces zero tax, distinct from NONE", () => {
    const tax = applyTax(weighted, spec("EXCLUSIVE", "0"));
    expect(tax.mode).toBe("EXCLUSIVE");
    expect(tax.taxTotalMinor).toBe(0n);
    expect(tax.trace).toContain("rate=0/1/100");
  });

  it("an active mode with no rate leaves the tax total incomplete (null)", () => {
    const tax = applyTax(weighted, spec("EXCLUSIVE", null));
    expect(tax.taxTotalMinor).toBeNull();
  });

  it("INCLUSIVE with no rate is incomplete too", () => {
    const tax = applyTax(weighted, spec("INCLUSIVE", null, "VAT"));
    expect(tax.taxTotalMinor).toBeNull();
  });

  it("NONE and explicit 0% give the same document total as no tax", () => {
    const lines = plT04UsLines();
    const none = summarizeEstimate(lines, { uplift: { mode: "NONE", percent: fromInt(0n) }, discount: { mode: "NONE", value: fromInt(0n) }, tax: TAX_NONE });
    const zero = summarizeEstimate(lines, { uplift: { mode: "NONE", percent: fromInt(0n) }, discount: { mode: "NONE", value: fromInt(0n) }, tax: spec("EXCLUSIVE", "0") });
    expect(none.totalMinor).toBe(72400n);
    expect(zero.totalMinor).toBe(72400n);
  });
});

describe("INCLUSIVE references", () => {
  it("REG-T-UA: 1 200 UAH at 20% contains 200 UAH of tax", () => {
    const tax = applyTax([{ id: "x", weight: { n: 120000n, d: 1n } }], spec("INCLUSIVE", "20", "VAT"));
    expect(tax.taxTotalMinor).toBe(20000n); // 200.00 UAH
  });

  it("REG-T-PL: 123.00 PLN at 23% contains 23.00 PLN of tax", () => {
    const tax = applyTax([{ id: "x", weight: { n: 12300n, d: 1n } }], spec("INCLUSIVE", "23", "VAT"));
    expect(tax.taxTotalMinor).toBe(2300n); // 23.00 PLN
  });

  it("REG-T-RU test configuration: 20% user rate — 100.00 → 120.00 EXCLUSIVE, 20.00 inside INCLUSIVE", () => {
    const excl = applyTax([{ id: "x", weight: { n: 10000n, d: 1n } }], spec("EXCLUSIVE", "20", "VAT"));
    expect(excl.taxTotalMinor).toBe(2000n);
    const incl = applyTax([{ id: "x", weight: { n: 12000n, d: 1n } }], spec("INCLUSIVE", "20", "VAT"));
    expect(incl.taxTotalMinor).toBe(2000n);
  });

  it("INCLUSIVE document total stays docNet with tax shown as included", () => {
    const s = summarizeEstimate(plT04UsLines(), {
      uplift: { mode: "NONE", percent: fromInt(0n) },
      discount: { mode: "NONE", value: fromInt(0n) },
      tax: spec("INCLUSIVE", "20", "VAT"),
    });
    expect(s.docNetMinor).toBe(72400n);
    expect(s.taxIncluded).toBe(true);
    // 72400 × 20/120 = 12066.67 → half-up 12067 minor.
    expect(s.taxTotalMinor).toBe(12067n);
    expect(s.totalMinor).toBe(72400n);
  });

  it("EXCLUSIVE with a missing rate makes the document total incomplete", () => {
    const s = summarizeEstimate(plT04UsLines(), {
      uplift: { mode: "NONE", percent: fromInt(0n) },
      discount: { mode: "NONE", value: fromInt(0n) },
      tax: spec("EXCLUSIVE", null),
    });
    expect(s.taxTotalMinor).toBeNull();
    expect(s.totalMinor).toBeNull();
  });

  it("rounds half-up: an exact-integer split is stable", () => {
    const tax = applyTax(
      [
        { id: "a", weight: { n: 5000n, d: 1n } },
        { id: "b", weight: { n: 5000n, d: 1n } },
      ],
      spec("EXCLUSIVE", "8.25"),
    );
    // 10000 × 0.0825 = 825 minor split evenly.
    expect(tax.taxTotalMinor).toBe(825n);
    expect(tax.perLine.get("a")).toBe(413n);
    expect(tax.perLine.get("b")).toBe(412n);
  });
});

/** Guard: rates are exact rationals — 8.25% never drifts through a float. */
describe("exactness", () => {
  it("M(72400 × 8.25%) = 5973 minor exactly", () => {
    const rate: Rat = div(fromDecimalString("8.25"), fromInt(100n));
    expect((rate.n * 72400n) / rate.d).toBe(5973n);
  });
});
