import { describe, expect, it } from "vitest";
import { calculatePlaster, packsOf, summarizeEstimate, areaDisplay2 } from "./calc";
import { computeRoomGeometry } from "./geometry";
import { fromDecimalString, fromInt, mul, toDecimalString, div } from "./rational";
import { lengthToM, RAT_FACTORS } from "./units";

const M = fromDecimalString;

describe("packsOf (N-02)", () => {
  it("packs(Q,U)=ceil(Q/U); packs(0,U)=0", () => {
    expect(packsOf(M("24.4"), fromInt(1n))).toBe(25n);
    expect(packsOf(fromInt(0n), fromInt(30n))).toBe(0n);
    expect(() => packsOf(fromInt(1n), fromInt(0n))).toThrow(/positive/);
  });
});

describe("plaster reference (PL-T01, TZ §5.1/§13)", () => {
  const input = {
    areaM2: M("24"),
    layerMm: M("20"),
    layerCount: 1,
    qKgPerM2PerMm: M("1.5"),
    bagKg: M("30"),
    bagPriceMinor: fromInt(65000n), // 650.00 in minor units
    reservePct: fromInt(10n),
    laborRatePerM2Minor: fromInt(85000n), // 850.00 in minor units
    laborCoef: fromInt(1n),
  };

  it("720 kg, bagsBase 24, 792 kg with reserve, 27 bags", () => {
    const r = calculatePlaster(input);
    expect(r.errors).toHaveLength(0);
    const material = r.lines.find((l) => l.slotKey === "pl.mix.bags")!;
    // mixMass = 24 × 20 × 1 × 1.5 = 720 kg; mixTarget = 792 kg.
    expect(toDecimalString(material.qtyExact!)).toBe("792");
    expect(material.packs).toBe(27n);
  });

  it("money: 27 bags × 650 = 17550; labor 24 × 850 = 20400", () => {
    const r = calculatePlaster(input);
    const material = r.lines.find((l) => l.slotKey === "pl.mix.bags")!;
    const labor = r.lines.find((l) => l.slotKey === "pl.labor")!;
    expect(material.amountMinor).toBe(1755000n);
    expect(labor.amountMinor).toBe(2040000n);
  });

  it(" fractional result rounds up once: 33 kg → 36.3 kg → 2 bags, not 3 (PL-T02)", () => {
    const r = calculatePlaster({
      ...input,
      areaM2: M("11"),
      layerMm: M("2"),
      qKgPerM2PerMm: M("1.5"), // 11 × 2 × 1.5 = 33 kg
      layerCount: 1,
    });
    const material = r.lines.find((l) => l.slotKey === "pl.mix.bags")!;
    expect(toDecimalString(material.qtyExact!)).toBe("36.3");
    expect(material.packs).toBe(2n);
  });
});

describe("N-04: null ≠ 0", () => {
  it("unknown price keeps the quantity, amount is null, line incomplete", () => {
    const r = calculatePlaster({
      areaM2: M("24"),
      layerMm: M("20"),
      layerCount: 1,
      qKgPerM2PerMm: M("1.5"),
      bagKg: M("30"),
      bagPriceMinor: null,
      reservePct: fromInt(10n),
      laborRatePerM2Minor: null,
      laborCoef: fromInt(1n),
    });
    expect(r.lines).toHaveLength(2);
    for (const line of r.lines) {
      expect(line.amountMinor).toBeNull();
      expect(line.status).toBe("incomplete");
      expect(line.qtyExact).not.toBeNull();
    }
  });

  it("zero area gives a zero line, no purchase, and no completeness penalty", () => {
    const r = calculatePlaster({
      areaM2: fromInt(0n),
      layerMm: M("20"),
      layerCount: 1,
      qKgPerM2PerMm: M("1.5"),
      bagKg: M("30"),
      bagPriceMinor: null,
      reservePct: fromInt(10n),
      laborRatePerM2Minor: null,
      laborCoef: fromInt(1n),
    });
    expect(r.lines[0]!.status).toBe("zero");
    expect(r.lines[0]!.packs).toBe(0n);
    expect(r.lines[0]!.amountMinor).toBe(0n);
  });

  it("missing consumption with a positive area is an error, not a zero bag (N-04)", () => {
    const r = calculatePlaster({
      areaM2: M("24"),
      layerMm: M("20"),
      layerCount: 1,
      qKgPerM2PerMm: null,
      bagKg: M("30"),
      bagPriceMinor: fromInt(65000n),
      reservePct: fromInt(10n),
      laborRatePerM2Minor: fromInt(85000n),
      laborCoef: fromInt(1n),
    });
    expect(r.errors.some((e) => e.code === "RATE_MISSING")).toBe(true);
    const material = r.lines.find((l) => l.slotKey === "pl.mix.bags")!;
    expect(material.amountMinor).toBeNull();
  });

  it("zero thickness with plastering enabled warns (N-04)", () => {
    const r = calculatePlaster({
      areaM2: M("24"),
      layerMm: fromInt(0n),
      layerCount: 1,
      qKgPerM2PerMm: M("1.5"),
      bagKg: M("30"),
      bagPriceMinor: fromInt(65000n),
      reservePct: fromInt(10n),
      laborRatePerM2Minor: fromInt(85000n),
      laborCoef: fromInt(1n),
    });
    expect(r.warnings.some((w) => w.code === "THICKNESS_ZERO")).toBe(true);
    expect(r.lines.find((l) => l.slotKey === "pl.mix.bags")!.packs).toBe(0n);
  });

  it("the summary reports a known part while unevaluated lines exist", () => {
    const r = calculatePlaster({
      areaM2: M("24"),
      layerMm: M("20"),
      layerCount: 1,
      qKgPerM2PerMm: M("1.5"),
      bagKg: M("30"),
      bagPriceMinor: fromInt(65000n),
      reservePct: fromInt(10n),
      laborRatePerM2Minor: null, // labor not priced
      laborCoef: fromInt(1n),
    });
    const s = summarizeEstimate(r.lines, {
      uplift: { mode: "NONE", percent: fromInt(0n) },
      discount: { mode: "NONE", value: fromInt(0n) },
    });
    expect(s.docNetMinor).toBeNull();
    expect(s.unevaluatedLines).toBe(1);
    expect(s.knownPartMinor).toBe(1755000n);
  });
});

describe("US-01 scenario: room in ft, areas in sq ft, 50 lb bags, USD", () => {
  // 12 × 10 × 8 ft; two doors 36×80 in, one window 48×36 in.
  const geometry = computeRoomGeometry({
    lengthM: lengthToM(fromInt(12n), "ft").si,
    widthM: lengthToM(fromInt(10n), "ft").si,
    heightM: lengthToM(fromInt(8n), "ft").si,
    openingGroups: [
      {
        id: "doors",
        kind: "door",
        count: 2,
        widthM: lengthToM(fromInt(36n), "in").si,
        heightM: lengthToM(fromInt(80n), "in").si,
        wallId: "L2",
      },
      {
        id: "window",
        kind: "window",
        count: 1,
        widthM: lengthToM(fromInt(48n), "in").si,
        heightM: lengthToM(fromInt(36n), "in").si,
        wallId: "W1",
      },
    ],
  });

  it("wall areas display exactly in sq ft: gross 352, net 300", () => {
    const toSqFt = (areaM2: { n: bigint; d: bigint }) =>
      areaDisplay2(div(areaM2, RAT_FACTORS.ft2ToM2));
    expect(toSqFt(geometry.wallGrossM2)).toBe("352.00");
    expect(toSqFt(geometry.wallNetM2)).toBe("300.00");
    expect(toSqFt(geometry.floorM2)).toBe("120.00");
  });

  it("mix mass equals 1200 lb exactly through the SI core", () => {
    const r = calculatePlaster({
      areaM2: geometry.wallNetM2,
      layerMm: fromDecimalString("12.7"), // exactly 0.5 in
      layerCount: 1,
      // 8 lb/(sq ft·in), converted exactly through N-01 factors.
      qKgPerM2PerMm: div(
        mul(fromInt(8n), RAT_FACTORS.lbToKg),
        div(mul(RAT_FACTORS.ft2ToM2, fromInt(254n)), fromInt(10n)),
      ),
      bagKg: mul(fromInt(50n), RAT_FACTORS.lbToKg), // exactly 50 lb
      bagPriceMinor: fromInt(2550n), // $25.50
      reservePct: fromInt(10n),
      // $3.25/sq ft, exact rational cents per m².
      laborRatePerM2Minor: div(fromInt(325n), RAT_FACTORS.ft2ToM2),
      laborCoef: fromInt(1n),
    });
    expect(r.errors).toHaveLength(0);

    const material = r.lines.find((l) => l.slotKey === "pl.mix.bags")!;
    // 1200 lb = 544.310844 kg exact; with reserve 1320 lb; bags 50 lb → 24 / 27.
    expect(toDecimalString(mul(material.qtyExact!, fromInt(1n)))).toBe("598.7419284");
    expect(material.packs).toBe(27n);
    expect(material.amountMinor).toBe(68850n); // 27 × $25.50

    const labor = r.lines.find((l) => l.slotKey === "pl.labor")!;
    expect(labor.amountMinor).toBe(97500n); // 300 sq ft × $3.25
  });

  it("estimate totals: $1663.50, +10% markup → $1829.85", () => {
    const r = calculatePlaster({
      areaM2: geometry.wallNetM2,
      layerMm: fromDecimalString("12.7"),
      layerCount: 1,
      qKgPerM2PerMm: div(
        mul(fromInt(8n), RAT_FACTORS.lbToKg),
        div(mul(RAT_FACTORS.ft2ToM2, fromInt(254n)), fromInt(10n)),
      ),
      bagKg: mul(fromInt(50n), RAT_FACTORS.lbToKg),
      bagPriceMinor: fromInt(2550n),
      reservePct: fromInt(10n),
      laborRatePerM2Minor: div(fromInt(325n), RAT_FACTORS.ft2ToM2),
      laborCoef: fromInt(1n),
    });
    const s = summarizeEstimate(r.lines, {
      uplift: { mode: "MARKUP", percent: fromInt(10n) },
      discount: { mode: "NONE", value: fromInt(0n) },
    });
    expect(s.subtotalMinor).toBe(166350n);
    expect(s.upliftTotalMinor).toBe(16635n);
    expect(s.docNetMinor).toBe(182985n);
  });
});
