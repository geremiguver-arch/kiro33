/**
 * Paint calculator references (TZ §5.4 PA-T01…T03-US, §5.7 SH-T01) and the
 * edge cases of the paint/putty stage: zero area, ceiling-only, walls-only,
 * 0 paint coats (primer only), large areas, reserve-vs-labor separation.
 */

import { describe, expect, it } from "vitest";
import { calculatePaint, paintAreaM2, type PaintCoatInput, type PaintInput, type PuttyInput } from "./paint";
import { RAT_FACTORS, liquidToL } from "./units";
import { type Rat, fromDecimalString, fromInt, mul, div, toDecimalString, ZERO } from "./rational";

const off = (areaM2: Rat): PaintCoatInput => ({
  enabled: false,
  areaM2,
  coats: 1,
  rateMode: "CONSUMPTION",
  coverageM2PerL: null,
  lPerM2: null,
  packL: null,
  packPriceMinor: null,
  reservePct: ZERO,
  laborRatePerM2Minor: null,
});

const ft2 = (sqft: string): Rat => mul(fromDecimalString(sqft), RAT_FACTORS.ft2ToM2);
const ft2PerGalToM2PerL = (coverage: Rat): Rat => div(mul(coverage, RAT_FACTORS.ft2ToM2), RAT_FACTORS.usGalToL);
const galToL = (gal: Rat): Rat => liquidToL(gal, "usGal").si;
const putty = (areaM2: Rat, over: Partial<PuttyInput> = {}): PuttyInput => ({
  enabled: false,
  areaM2,
  layers: 1,
  rateKgPerM2: null,
  bagKg: null,
  bagPriceMinor: null,
  reservePct: ZERO,
  laborRatePerM2Minor: null,
  ...over,
});

/** PA-T03-US (TZ §5.4) verbatim: $952.00 over paint + primer + labor. */
function paintT03US(): PaintInput {
  const area = ft2("600"); // 600 sq ft of GEO-03 net surface
  const paint: PaintCoatInput = {
    enabled: true,
    areaM2: area,
    coats: 2,
    rateMode: "COVERAGE",
    coverageM2PerL: ft2PerGalToM2PerL(fromDecimalString("350")), // 350 sq ft/US gal per coat
    lPerM2: null,
    packL: galToL(fromInt(1n)), // 1 US gal can
    packPriceMinor: fromDecimalString("3850"), // $38.50
    reservePct: fromDecimalString("10"),
    laborRatePerM2Minor: div(fromInt(125n), RAT_FACTORS.ft2ToM2), // $1.25 per sq ft per cycle
  };
  const primer: PaintCoatInput = {
    enabled: true,
    areaM2: area,
    coats: 1,
    rateMode: "COVERAGE",
    coverageM2PerL: ft2PerGalToM2PerL(fromDecimalString("300")), // 300 sq ft/US gal
    lPerM2: null,
    packL: galToL(fromInt(1n)),
    packPriceMinor: fromDecimalString("2400"), // $24.00
    reservePct: ZERO,
    laborRatePerM2Minor: null, // no separate priming rate in the reference
  };
  return { primer, paint, putty: putty(area) };
}

describe("paint (PA, TZ §5.4)", () => {
  it("PA-T03-US verbatim: 4 gal paint, 2 gal primer, $952.00 total", () => {
    const result = calculatePaint(paintT03US());
    expect(result.errors).toEqual([]);
    expect(result.warnings).toEqual([]);

    const paintLine = result.lines.find((l) => l.slotKey === "pa.paint")!;
    // 600×2/350 = 24/7 gal; with 10%: 132/35 ≈ 3.771429 gal → 4 packs.
    expect(paintLine.packs).toBe(4n);
    expect(paintLine.amountMinor).toBe(15400n); // 4 × $38.50

    const primerLine = result.lines.find((l) => l.slotKey === "pa.primer")!;
    expect(primerLine.packs).toBe(2n); // 600/300 = 2 gal exactly
    expect(primerLine.amountMinor).toBe(4800n); // 2 × $24.00

    const painting = result.lines.find((l) => l.slotKey === "pa.painting")!;
    expect(painting.amountMinor).toBe(75000n); // 600 sq ft × $1.25 per cycle
    // No separate priming rate → no priming line at all.
    expect(result.lines.find((l) => l.slotKey === "pa.priming")).toBeUndefined();

    const total = result.lines.reduce((acc, l) => acc + (l.amountMinor ?? 0n), 0n);
    expect(total).toBe(95200n); // $952.00

    // The exact litres figures stay traceable in the "Why?" view:
    // 24/7 gal with the 10% reserve is 132/35 gal, converted to litres exactly.
    const targetGal = div(mul(fromInt(600n * 2n * 11n), fromInt(1n)), fromInt(350n * 10n));
    const targetL = mul(targetGal, RAT_FACTORS.usGalToL);
    expect(paintLine.trace.map((s) => s.op)).toEqual(["litres", "target", "packs"]);
    expect(paintLine.trace.find((s) => s.op === "target")!.exactValue).toBe(`${targetL.n}/${targetL.d}`);
  });

  it("PA-T01 verbatim (metric): 9.774 L → 2×5 L; primer 5.8644 L → 2×3 L; 20 304.50 ₽", () => {
    const area = fromDecimalString("48.87");
    const result = calculatePaint({
      primer: {
        enabled: true,
        areaM2: area,
        coats: 1,
        rateMode: "CONSUMPTION",
        coverageM2PerL: null,
        lPerM2: fromDecimalString("0.12"),
        packL: fromInt(3n),
        packPriceMinor: fromInt(40000n),
        reservePct: ZERO,
        laborRatePerM2Minor: null,
      },
      paint: {
        enabled: true,
        areaM2: area,
        coats: 2,
        rateMode: "COVERAGE",
        coverageM2PerL: fromInt(10n),
        lPerM2: null,
        packL: fromInt(5n),
        packPriceMinor: fromInt(120000n),
        reservePct: ZERO,
        laborRatePerM2Minor: fromInt(35000n), // 350 ₽/m² per cycle
      },
      putty: putty(area),
    });
    expect(result.errors).toEqual([]);

    const paintLine = result.lines.find((l) => l.slotKey === "pa.paint")!;
    expect(toDecimalString(paintLine.qtyExact!)).toBe("9.774"); // exactly
    expect(paintLine.packs).toBe(2n);
    expect(paintLine.amountMinor).toBe(240000n); // 2 × 1 200 ₽

    const primerLine = result.lines.find((l) => l.slotKey === "pa.primer")!;
    expect(toDecimalString(primerLine.qtyExact!)).toBe("5.8644"); // exactly
    expect(primerLine.packs).toBe(2n);
    expect(primerLine.amountMinor).toBe(80000n); // 2 × 400 ₽

    const painting = result.lines.find((l) => l.slotKey === "pa.painting")!;
    expect(painting.amountMinor).toBe(1710450n); // 17 104.50 ₽

    const total = result.lines.reduce((acc, l) => acc + (l.amountMinor ?? 0n), 0n);
    expect(total).toBe(2030450n); // 20 304.50 ₽
  });

  it("PA-T02: a zero coverage is an error at A > 0; A = 0 produces no pack", () => {
    const base = paintT03US();
    const zeroCoverage = calculatePaint({
      ...base,
      paint: { ...base.paint, coverageM2PerL: ZERO },
    });
    expect(zeroCoverage.errors.map((e) => e.code)).toContain("PAINT_RATE_ZERO");
    expect(zeroCoverage.lines.find((l) => l.slotKey === "pa.paint")!.packs).toBeNull();

    const zeroArea = calculatePaint({
      primer: { ...base.primer, areaM2: ZERO },
      paint: { ...base.paint, areaM2: ZERO },
      putty: putty(ZERO),
    });
    const paintLine = zeroArea.lines.find((l) => l.slotKey === "pa.paint")!;
    expect(paintLine.status).toBe("zero");
    expect(paintLine.packs).toBe(0n);
    expect(paintLine.amountMinor).toBe(0n);
  });

  it("0 paint coats keeps the primer job: no paint/painting lines, primer computes", () => {
    const input = paintT03US();
    const result = calculatePaint({ ...input, paint: { ...input.paint, coats: 0 } });
    expect(result.errors).toEqual([]);
    expect(result.lines.find((l) => l.slotKey === "pa.paint")).toBeUndefined();
    expect(result.lines.find((l) => l.slotKey === "pa.painting")).toBeUndefined();
    expect(result.lines.find((l) => l.slotKey === "pa.primer")!.packs).toBe(2n);
  });

  it("missing rate or pack is an explicit incompleteness, never a zero purchase (N-04)", () => {
    const input = paintT03US();
    const noRate = calculatePaint({ ...input, paint: { ...input.paint, coverageM2PerL: null } });
    expect(noRate.errors.map((e) => e.code)).toContain("PAINT_RATE_MISSING");

    const noPack = calculatePaint({ ...input, paint: { ...input.paint, packL: null } });
    expect(noPack.errors.map((e) => e.code)).toContain("PAINT_PACK_MISSING");
    const paintLine = noPack.lines.find((l) => l.slotKey === "pa.paint")!;
    expect(paintLine.qtyExact).not.toBeNull();
    expect(paintLine.packs).toBeNull();
    expect(paintLine.amountMinor).toBeNull();
    expect(paintLine.status).toBe("incomplete");
  });

  it("the reserve enlarges the purchase but never the painted area or the labor pay", () => {
    const base = paintT03US();
    const none = calculatePaint({ ...base, paint: { ...base.paint, reservePct: ZERO } });
    const big = calculatePaint({ ...base, paint: { ...base.paint, reservePct: fromInt(50n) } });
    const laborNone = none.lines.find((l) => l.slotKey === "pa.painting")!.amountMinor;
    const laborBig = big.lines.find((l) => l.slotKey === "pa.painting")!.amountMinor;
    expect(laborBig).toBe(laborNone);
    expect(big.lines.find((l) => l.slotKey === "pa.paint")!.packs!).toBeGreaterThan(
      none.lines.find((l) => l.slotKey === "pa.paint")!.packs!,
    );
  });

  it("large areas stay exact and within range", () => {
    const area = fromInt(100000n); // 100 000 m², the N-03 physical cap
    const result = calculatePaint({
      primer: off(area),
      paint: {
        enabled: true,
        areaM2: area,
        coats: 2,
        rateMode: "COVERAGE",
        coverageM2PerL: fromInt(10n),
        lPerM2: null,
        packL: fromInt(5n),
        packPriceMinor: fromInt(1000n),
        reservePct: ZERO,
        laborRatePerM2Minor: fromInt(100n),
      },
      putty: putty(area),
    });
    expect(result.errors).toEqual([]);
    const paintLine = result.lines.find((l) => l.slotKey === "pa.paint")!;
    expect(paintLine.packs).toBe(4000n); // 100 000 × 2 / 10 = 20 000 L → 4 000 packs of 5 L
    expect(paintLine.amountMinor).toBe(4000000n);
  });

  it("the area sums walls and ceiling; null surface contributes nothing", () => {
    expect(paintAreaM2(null, null)).toEqual(ZERO);
    expect(paintAreaM2(null, fromInt(20n))).toEqual(fromInt(20n)); // ceiling only
    expect(paintAreaM2(fromInt(36n), null)).toEqual(fromInt(36n)); // walls only
    expect(paintAreaM2(fromInt(36n), fromInt(20n))).toEqual(fromInt(56n));
  });

  it("a disabled coat and a disabled putty stage produce no lines at all", () => {
    const area = fromInt(20n);
    const result = calculatePaint({ primer: off(area), paint: off(area), putty: putty(area) });
    expect(result.lines).toEqual([]);
    expect(result.errors).toEqual([]);
  });
});

describe("putty (SH §5.7 shape)", () => {
  it("SH-T01 numbers: 20 m², 2 layers × 1.2 kg/(m²·layer), 10% → 3×20 kg, 8 500 ₽", () => {
    const area = fromInt(20n);
    const result = calculatePaint({
      primer: off(area),
      paint: off(area),
      putty: putty(area, {
        enabled: true,
        layers: 2,
        rateKgPerM2: fromDecimalString("1.2"),
        bagKg: fromInt(20n),
        bagPriceMinor: fromInt(70000n), // 700 ₽
        reservePct: fromDecimalString("10"),
        laborRatePerM2Minor: fromInt(32000n), // 320 ₽/m²
      }),
    });
    expect(result.errors).toEqual([]);
    const puttyLine = result.lines.find((l) => l.slotKey === "pa.putty")!;
    expect(toDecimalString(puttyLine.qtyExact!)).toBe("52.8"); // 48 kg with the 10% reserve
    expect(puttyLine.packs).toBe(3n); // ceil(52.8/20)
    expect(puttyLine.amountMinor).toBe(210000n); // 3 × 700 ₽ = 2 100 ₽
    const puttying = result.lines.find((l) => l.slotKey === "pa.puttying")!;
    expect(puttying.amountMinor).toBe(640000n); // 20 × 320 = 6 400 ₽
  });

  it("an unknown putty rate keeps the quantity as an incomplete line (N-04)", () => {
    const area = fromInt(20n);
    const result = calculatePaint({
      primer: off(area),
      paint: off(area),
      putty: putty(area, { enabled: true, layers: 2, rateKgPerM2: null, bagKg: fromInt(20n) }),
    });
    expect(result.errors.map((e) => e.code)).toContain("PUTTY_RATE_MISSING");
    const puttyLine = result.lines.find((l) => l.slotKey === "pa.putty")!;
    expect(puttyLine.packs).toBeNull();
    expect(puttyLine.status).toBe("incomplete");
  });
});
