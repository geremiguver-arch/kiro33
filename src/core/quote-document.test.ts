/**
 * Quote-document engine tests — the adapted donor quote-calc.test.ts
 * (TZ §13.2, DEC-07). Original USD checks are preserved verbatim in meaning
 * (minor units, allocation, INCLUSIVE); RUB references and FIN-T01…T07-US
 * are added per §13.2. Ties sort by lineId (ASCII), not by index.
 */

import { describe, expect, it } from "vitest";
import { computeQuoteTotals, type QuoteDocumentInput, type QuoteLine } from "./quote-document";
import { fromDecimalString, fromInt } from "./rational";

function line(lineId: string, overrides: Partial<QuoteLine> = {}): QuoteLine {
  return {
    lineId,
    qtyExact: fromInt(1n),
    unitPriceMinor: 1000n,
    taxRatePct: null,
    lineDiscountPct: fromInt(0n),
    isSection: false,
    inUpliftBase: true,
    ...overrides,
  };
}

function doc(lines: QuoteLine[], overrides: Partial<QuoteDocumentInput> = {}): QuoteDocumentInput {
  return {
    lines,
    uplift: { mode: "NONE", percent: fromInt(0n) },
    discount: { mode: "NONE", value: fromInt(0n) },
    taxMode: "NONE",
    taxRatePct: null,
    ...overrides,
  };
}

const pct = (n: number) => fromDecimalString(String(n));

describe("computeQuoteTotals — donor USD checks preserved", () => {
  it("returns all zeros for an empty lines list", () => {
    const totals = computeQuoteTotals(doc([]));
    expect(totals.subtotal).toBe(0n);
    expect(totals.discountTotal).toBe(0n);
    expect(totals.taxTotal).toBe(0n);
    expect(totals.total).toBe(0n);
    expect(totals.taxBreakdown).toEqual([]);
    expect(totals.lines).toEqual([]);
  });

  it("computes a single line without discounts or tax", () => {
    const totals = computeQuoteTotals(doc([line("a", { qtyExact: fromInt(2n), unitPriceMinor: 1500n })]));
    expect(totals.subtotal).toBe(3000n);
    expect(totals.total).toBe(3000n);
    expect(totals.lines[0]?.lineTotal).toBe(3000n);
  });

  it("handles fractional quantity 0.5 × $333.33 (donor §4.3.9)", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromDecimalString("0.5"), unitPriceMinor: 33333n })]),
    );
    // 16666.5 → half-up → 16667
    expect(totals.subtotal).toBe(16667n);
    expect(totals.lines[0]?.lineTotal).toBe(16667n);
  });

  it("rounds half-up on the .5 boundary (0.125 × $1.00)", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromDecimalString("0.125"), unitPriceMinor: 100n })]),
    );
    expect(totals.subtotal).toBe(13n);
  });

  it("handles large quantities beyond any 32-bit cent storage (no MAX_STORED_CENTS)", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromInt(1000n), unitPriceMinor: 1234567n })]),
    );
    expect(totals.subtotal).toBe(12_345_670_00n);
    expect(totals.total).toBe(12_345_670_00n);
  });

  it("sums multiple lines into the subtotal", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 1000n }), line("b", { qtyExact: fromInt(3n), unitPriceMinor: 250n })]),
    );
    expect(totals.subtotal).toBe(1750n);
  });

  it("excludes sections from all amounts but keeps them in line totals", () => {
    const totals = computeQuoteTotals(
      doc([
        line("s1", { isSection: true, qtyExact: fromInt(0n), unitPriceMinor: 0n }),
        line("a", { unitPriceMinor: 2000n }),
        line("s2", { isSection: true, qtyExact: fromInt(0n), unitPriceMinor: 0n }),
        line("b", { unitPriceMinor: 3000n }),
      ]),
    );
    expect(totals.subtotal).toBe(5000n);
    expect(totals.lines[0]?.lineTotal).toBe(0n);
    expect(totals.lines).toHaveLength(4);
  });
});

describe("computeQuoteTotals — document discount", () => {
  const items = (): QuoteLine[] => [line("a", { unitPriceMinor: 6000n }), line("b", { unitPriceMinor: 4000n })];

  it("applies PERCENT document discount", () => {
    const totals = computeQuoteTotals(doc(items(), { discount: { mode: "PERCENT", value: pct(10) } }));
    expect(totals.subtotal).toBe(10000n);
    expect(totals.discountTotal).toBe(1000n);
    expect(totals.total).toBe(9000n);
  });

  it("applies FIXED document discount in minor units", () => {
    const totals = computeQuoteTotals(doc(items(), { discount: { mode: "FIXED", value: fromInt(2500n) } }));
    expect(totals.discountTotal).toBe(2500n);
    expect(totals.total).toBe(7500n);
  });

  it("clamps FIXED discount above the base with the clamp flag", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 5000n })], { discount: { mode: "FIXED", value: fromInt(99999n) } }),
    );
    expect(totals.discountTotal).toBe(5000n);
    expect(totals.total).toBe(0n);
    expect(totals.taxTotal).toBe(0n);
    expect(totals.discountClamped).toBe(true);
  });

  it("rounds PERCENT document discount half-up on the cent boundary (25¢, 50% → 13¢)", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 25n })], { discount: { mode: "PERCENT", value: pct(50) } }),
    );
    expect(totals.discountTotal).toBe(13n);
    expect(totals.total).toBe(12n);
  });

  it("the discount base is Σ bill[i] — delivery/lifting join it (§6.1, §13.2)", () => {
    const totals = computeQuoteTotals(
      doc(
        [
          line("a", { unitPriceMinor: 6000n }),
          line("b", { unitPriceMinor: 4000n }),
          line("d", { unitPriceMinor: 1000n, inUpliftBase: false }),
        ],
        { discount: { mode: "PERCENT", value: pct(10) } },
      ),
    );
    // base 11000 → discount 1100
    expect(totals.discountTotal).toBe(1100n);
    expect(totals.total).toBe(9900n);
  });
});

describe("computeQuoteTotals — uplift (§6.1, added per §13.2)", () => {
  it("adds MARKUP over participating lines only; delivery stays outside the base", () => {
    const totals = computeQuoteTotals(
      doc(
        [line("a", { unitPriceMinor: 10000n }), line("d", { unitPriceMinor: 1000n, inUpliftBase: false })],
        { uplift: { mode: "MARKUP", percent: pct(10) } },
      ),
    );
    // bill = gross 11000 + markup 10% of 10000 (delivery excluded) = 12000.
    expect(totals.subtotal).toBe(12000n);
    expect(totals.lines[0]?.lineTotal).toBe(11000n);
    expect(totals.lines[1]?.lineTotal).toBe(1000n);
  });

  it("applies MARGIN 20% → 14 375 ₽ on the 11 500 ₽ base (FIN-T01)", () => {
    // 12.5 h × 800 ₽ = 10 000 ₽ labor + 1 500 ₽ overheads = 11 500 ₽ base.
    const totals = computeQuoteTotals(
      doc(
        [
          line("labor", { qtyExact: fromDecimalString("12.5"), unitPriceMinor: 80000n }),
          line("overhead", { unitPriceMinor: 150000n }),
        ],
        { uplift: { mode: "MARGIN", percent: pct(20) } },
      ),
    );
    expect(totals.subtotal).toBe(1437500n);
  });

  it("applies MARKUP 20% → 13 800 ₽ on the 11 500 ₽ base (FIN-T01)", () => {
    const totals = computeQuoteTotals(
      doc(
        [
          line("labor", { qtyExact: fromDecimalString("12.5"), unitPriceMinor: 80000n }),
          line("overhead", { unitPriceMinor: 150000n }),
        ],
        { uplift: { mode: "MARKUP", percent: pct(20) } },
      ),
    );
    expect(totals.subtotal).toBe(1380000n);
  });

  it("zero overheads → 10 000 ₽ base untouched (FIN-T01, uplift NONE)", () => {
    const totals = computeQuoteTotals(
      doc([line("labor", { qtyExact: fromDecimalString("12.5"), unitPriceMinor: 80000n })]),
    );
    expect(totals.subtotal).toBe(1000000n);
  });
});

describe("computeQuoteTotals — EXCLUSIVE tax", () => {
  it("adds tax on top of the discounted base", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 10000n })], { taxMode: "EXCLUSIVE", taxRatePct: fromDecimalString("8.25") }),
    );
    expect(totals.subtotal).toBe(10000n);
    expect(totals.taxTotal).toBe(825n);
    expect(totals.total).toBe(10825n);
  });

  it("rounds group tax half-up on the cent boundary", () => {
    // 16667 × 8.25% = 1375.0275 → 1375
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromDecimalString("0.5"), unitPriceMinor: 33333n })], {
        taxMode: "EXCLUSIVE",
        taxRatePct: fromDecimalString("8.25"),
      }),
    );
    expect(totals.subtotal).toBe(16667n);
    expect(totals.taxTotal).toBe(1375n);
    expect(totals.total).toBe(18042n);
  });

  it("applies tax after the document discount", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 10000n })], {
        discount: { mode: "PERCENT", value: pct(10) },
        taxMode: "EXCLUSIVE",
        taxRatePct: pct(10),
      }),
    );
    expect(totals.taxBreakdown).toEqual([{ ratePct: pct(10), base: 9000n, tax: 900n }]);
    expect(totals.total).toBe(9900n);
  });

  it("yields an incomplete (null) tax total when the rate is missing (§6.2)", () => {
    const totals = computeQuoteTotals(doc([line("a", { unitPriceMinor: 5000n })], { taxMode: "EXCLUSIVE" }));
    expect(totals.taxTotal).toBeNull();
    expect(totals.total).toBeNull();
  });
});

describe("computeQuoteTotals — INCLUSIVE tax", () => {
  it("extracts tax from prices and keeps total equal to the base", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 10800n })], { taxMode: "INCLUSIVE", taxRatePct: pct(8) }),
    );
    // tax = 10800 × 8 / 108 = 800
    expect(totals.taxTotal).toBe(800n);
    expect(totals.total).toBe(10800n);
    expect(totals.taxBreakdown).toEqual([{ ratePct: pct(8), base: 10800n, tax: 800n }]);
  });

  it("extracts INCLUSIVE tax from the discounted base", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 10800n })], {
        discount: { mode: "FIXED", value: fromInt(800n) },
        taxMode: "INCLUSIVE",
        taxRatePct: pct(8),
      }),
    );
    // base 10000 → tax = 10000 × 8/108 = 740.74… → 741
    expect(totals.taxTotal).toBe(741n);
    expect(totals.total).toBe(10000n);
  });

  it("yields zero tax for an explicit zero rate", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 5000n })], { taxMode: "INCLUSIVE", taxRatePct: pct(0) }),
    );
    expect(totals.taxTotal).toBe(0n);
    expect(totals.total).toBe(5000n);
  });
});

describe("computeQuoteTotals — mixed rates", () => {
  it("builds a breakdown per rate and sums it into taxTotal", () => {
    const totals = computeQuoteTotals(
      doc(
        [line("a", { unitPriceMinor: 10000n, taxRatePct: pct(10) }), line("b", { unitPriceMinor: 5000n, taxRatePct: pct(0) })],
        { taxMode: "EXCLUSIVE", taxRatePct: fromDecimalString("8.25") },
      ),
    );
    expect(totals.taxBreakdown).toEqual([
      { ratePct: pct(0), base: 5000n, tax: 0n },
      { ratePct: pct(10), base: 10000n, tax: 1000n },
    ]);
    expect(totals.taxTotal).toBe(1000n);
    expect(totals.total).toBe(16000n);
  });

  it("lets a line override the document rate", () => {
    const totals = computeQuoteTotals(
      doc(
        [line("a", { unitPriceMinor: 10000n, taxRatePct: pct(5) }), line("b", { unitPriceMinor: 10000n })],
        { taxMode: "EXCLUSIVE", taxRatePct: pct(8) },
      ),
    );
    expect(totals.taxBreakdown).toEqual([
      { ratePct: pct(5), base: 10000n, tax: 500n },
      { ratePct: pct(8), base: 10000n, tax: 800n },
    ]);
    expect(totals.lines[0]?.taxRatePct).toEqual(pct(5));
    expect(totals.lines[1]?.taxRatePct).toEqual(pct(8));
  });

  it("distributes the document discount across rates so bases sum to the discounted base", () => {
    const totals = computeQuoteTotals(
      doc(
        [line("a", { unitPriceMinor: 10000n, taxRatePct: pct(10) }), line("b", { unitPriceMinor: 10000n, taxRatePct: pct(5) })],
        { discount: { mode: "FIXED", value: fromInt(1000n) }, taxMode: "EXCLUSIVE", taxRatePct: pct(8) },
      ),
    );
    // 1000 split evenly: 500 per rate group
    expect(totals.taxBreakdown).toEqual([
      { ratePct: pct(5), base: 9500n, tax: 475n },
      { ratePct: pct(10), base: 9500n, tax: 950n },
    ]);
    expect(totals.taxBreakdown.reduce((sum, g) => sum + g.base, 0n)).toBe(19000n);
    expect(totals.total).toBe(19000n + 1425n);
  });

  it("rounds group tax once per group, not per line (2 lines × 33¢ at 10%)", () => {
    // Per line 33 × 10% = 3.3 → per-line rounding would give 4+4 = 8;
    // group base 66 → 6.6 → 7.
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 33n }), line("b", { unitPriceMinor: 33n })], {
        taxMode: "EXCLUSIVE",
        taxRatePct: pct(10),
      }),
    );
    expect(totals.taxTotal).toBe(7n);
  });

  it("allocates per-line tax so line amounts sum to taxTotal", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { unitPriceMinor: 3333n }), line("b", { unitPriceMinor: 3333n }), line("c", { unitPriceMinor: 3333n })], {
        taxMode: "EXCLUSIVE",
        taxRatePct: fromDecimalString("8.25"),
      }),
    );
    const lineTaxSum = totals.lines.reduce((sum, l) => sum + l.taxAmount, 0n);
    expect(lineTaxSum).toBe(totals.taxTotal);
  });
});

describe("computeQuoteTotals — lineId tie-breaking (§13.2, TZ §6)", () => {
  it("gives the whole remainder to the ASCII-greatest lineId on equal weights (FIN-T03 shape)", () => {
    // Three equal 1¢ lines, fixed discount 2¢: ideal 2/3 each, floors 0,
    // remainder 2 → the two largest fractions tie → lineIds "c" and "b" win.
    const totals = computeQuoteTotals(
      doc(
        [line("a", { unitPriceMinor: 1n }), line("b", { unitPriceMinor: 1n }), line("c", { unitPriceMinor: 1n })],
        { discount: { mode: "FIXED", value: fromInt(2n) } },
      ),
    );
    const byId = new Map(totals.lines.map((l) => [l.lineId, l.lineTotal]));
    expect(byId.get("a")).toBe(0n);
    expect(byId.get("b")).toBe(0n);
    expect(byId.get("c")).toBe(1n);
    expect(totals.discountTotal).toBe(2n);
  });

  it("is independent of the input order — the same set of lineIds yields the same allocation", () => {
    const make = (ids: string[]): QuoteDocumentInput =>
      doc(
        ids.map((id) => line(id, { unitPriceMinor: 1n })),
        { discount: { mode: "FIXED", value: fromInt(2n) } },
      );
    const abc = computeQuoteTotals(make(["a", "b", "c"]));
    const cba = computeQuoteTotals(make(["c", "b", "a"]));
    expect(abc.lines.map((l) => [l.lineId, l.lineTotal])).toEqual(
      [...cba.lines.map((l) => [l.lineId, l.lineTotal])].sort(),
    );
    const byIdAbc = new Map(abc.lines.map((l) => [l.lineId, l.lineTotal]));
    const byIdCba = new Map(cba.lines.map((l) => [l.lineId, l.lineTotal]));
    for (const id of ["a", "b", "c"]) expect(byIdAbc.get(id)).toBe(byIdCba.get(id));
  });
});

describe("computeQuoteTotals — RUB references (§13.2: RUB tests added)", () => {
  it("FIN-T02: 2.55 × 1.03 ₽ → 2.63 ₽ half-up, kopecks never lost", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromDecimalString("2.55"), unitPriceMinor: 103n })]),
    );
    // 2.55 × 103 kopecks = 262.65 → 263 kopecks = 2.63 ₽
    expect(totals.subtotal).toBe(263n);
  });

  it("FIN-T02: 0.5 × 0.01 ₽ → 0.01 ₽ (half-up on the exact rational)", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromDecimalString("0.5"), unitPriceMinor: 1n })]),
    );
    expect(totals.subtotal).toBe(1n);
  });

  it("FIN-T02: two separate 0.005 ₽ results give 0.02 ₽, not 0.01 ₽", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromDecimalString("0.5"), unitPriceMinor: 1n }), line("b", { qtyExact: fromDecimalString("0.5"), unitPriceMinor: 1n })]),
    );
    expect(totals.subtotal).toBe(2n);
  });

  it("FIN-T04: A=100 ₽ −10% positional, B=50 ₽, doc −14 ₽, A 20% B 10% — EXCLUSIVE 146.70 ₽", () => {
    const totals = computeQuoteTotals(
      doc(
        [
          line("a", { unitPriceMinor: 10000n, lineDiscountPct: pct(10) }),
          line("b", { unitPriceMinor: 5000n, taxRatePct: pct(10) }),
        ],
        { discount: { mode: "FIXED", value: fromInt(1400n) }, taxMode: "EXCLUSIVE", taxRatePct: pct(20) },
      ),
    );
    // bill 15000; positional −1000 → base 14000; doc −1400 split 900/500 (9/5 ₽);
    // net A 8100, B 4500. EXCLUSIVE: 16.20 + 4.50 = 20.70 ₽; total 146.70 ₽.
    expect(totals.subtotal).toBe(15000n);
    expect(totals.discountTotal).toBe(2400n);
    expect(totals.taxBreakdown).toEqual([
      { ratePct: pct(10), base: 4500n, tax: 450n },
      { ratePct: pct(20), base: 8100n, tax: 1620n },
    ]);
    expect(totals.taxTotal).toBe(2070n);
    expect(totals.total).toBe(14670n);
  });

  it("FIN-T04 INCLUSIVE: tax 13,50 + 4,09 = 17,59 ₽, total 126,00 ₽", () => {
    const totals = computeQuoteTotals(
      doc(
        [
          line("a", { unitPriceMinor: 10000n, lineDiscountPct: pct(10) }),
          line("b", { unitPriceMinor: 5000n, taxRatePct: pct(10) }),
        ],
        { discount: { mode: "FIXED", value: fromInt(1400n) }, taxMode: "INCLUSIVE", taxRatePct: pct(20) },
      ),
    );
    // A: 8100 × 20/120 = 1350; B: 4500 × 10/110 = 409.09… → 409 (group once).
    expect(totals.taxBreakdown).toEqual([
      { ratePct: pct(10), base: 4500n, tax: 409n },
      { ratePct: pct(20), base: 8100n, tax: 1350n },
    ]);
    expect(totals.taxTotal).toBe(1759n);
    expect(totals.total).toBe(12600n);
  });

  it("keeps RUB kopecks exact on a large price (17 550,45 ₽)", () => {
    const totals = computeQuoteTotals(doc([line("a", { unitPriceMinor: 1755045n })]));
    expect(totals.subtotal).toBe(1755045n);
  });
});

describe("computeQuoteTotals — composite", () => {
  it("combines sections, discounts and mixed exclusive rates", () => {
    const totals = computeQuoteTotals(
      doc(
        [
          line("s", { isSection: true, qtyExact: fromInt(0n), unitPriceMinor: 0n }),
          line("a", { qtyExact: fromInt(2n), unitPriceMinor: 5000n, taxRatePct: pct(10) }),
          line("b", { unitPriceMinor: 10000n }),
        ],
        { discount: { mode: "PERCENT", value: pct(5) }, taxMode: "EXCLUSIVE", taxRatePct: fromDecimalString("8.25") },
      ),
    );
    // subtotal 20000; doc discount 5% = 1000 → base 19000
    expect(totals.subtotal).toBe(20000n);
    expect(totals.discountTotal).toBe(1000n);
    expect(totals.taxBreakdown).toEqual([
      { ratePct: fromDecimalString("8.25"), base: 9500n, tax: 784n }, // 9500 × 8.25% = 783.75 → 784
      { ratePct: pct(10), base: 9500n, tax: 950n },
    ]);
    expect(totals.taxTotal).toBe(1734n);
    expect(totals.total).toBe(19000n + 1734n);
    expect(totals.lines[0]?.lineTotal).toBe(0n);
    expect(totals.lines[0]?.taxRatePct).toBeNull();
  });

  it("never produces negative totals with a maximal percentage discount", () => {
    const totals = computeQuoteTotals(
      doc([line("a", { qtyExact: fromInt(3n), unitPriceMinor: 999n })], {
        discount: { mode: "PERCENT", value: pct(100) },
        taxMode: "EXCLUSIVE",
        taxRatePct: pct(20),
      }),
    );
    expect(totals.subtotal).toBe(2997n);
    expect(totals.total).toBe(0n);
    expect(totals.taxTotal).toBe(0n);
    expect(totals.discountTotal).toBe(2997n);
  });
});
