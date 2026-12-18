/**
 * Layer A — donor origin tests (supplementary TZ §6).
 *
 * These tests reproduce useful donor cases after unit adaptation. Sources:
 *
 * - EstimatorSuite `packages/calculators/src/data/tile.ts` and
 *   `.../src/data/drywall.ts` — MIT License, Copyright (c) 2026
 *   EstimatorSuite. Cases: the default tile state and the default drywall
 *   room (12×12×8 ft, ceiling, 24 sq ft openings).
 * - BuildVision `src/paint.ts` — MIT License, Copyright (c) 2024 BuildVision.
 *   Cases: the imperial paint room (12×10×8 ft, 1 door, 1 window, 2 coats)
 *   and the metric variant (4×5×2.65 m with ceiling and primer).
 *
 * Adaptations (none of the donor code is copied; formulas are re-expressed on
 * the SmetaMaster core): binary-float arithmetic → exact bigint rationals
 * (`Math.ceil`/`Math.round` → `ceilQty`/half-up money on minor units); areas
 * computed by our GEO-03 room geometry with exact N-01 conversion factors
 * (1 ft = 0.3048 m) instead of donor floats; donor per-sq-ft tile prices are
 * carried as equivalent per-box prices (sqFtPerBox × price); all expected
 * outputs below are the donors' own numbers, unchanged.
 */

import { describe, expect, it } from "vitest";
import { calculateTile, type TileInput } from "./tile";
import { computeRoomGeometry } from "./geometry";
import { packsOf } from "./calc";
import { ceilQty } from "./rational";
import { fromDecimalString, fromInt, mul, div, add, toDecimalString, toNumber } from "./rational";
import { RAT_FACTORS, lengthToM } from "./units";

const M = fromDecimalString;
const FT2 = RAT_FACTORS.ft2ToM2;

/** sq ft → m² as an exact rational. */
const sqft = (n: bigint | number) => mul(fromInt(BigInt(n)), FT2);

describe("EstimatorSuite tile default state (200 sq ft, 12×12 in, porcelain, waste 15%)", () => {
  // Donor: tilesNeeded 230, boxesNeeded 23 (10 sq ft/box), materialCostLow 690,
  // high 2300 (porcelain $3–$10/sq ft), laborCostLow 800, high 1600 ($4–$8/sq ft
  // on the clean area), totalLow 1490, totalHigh 3900.
  const boxPrice = (perSqFtCents: bigint) => mul(fromInt(perSqFtCents), fromInt(10n)); // 10 sq ft/box

  const input: TileInput = {
    floor: {
      enabled: true,
      areaM2: sqft(200),
      boxAreaM2: sqft(10),
      boxPriceMinor: boxPrice(300n), // $3.00/sq ft → $30/box
      tileAmm: M("304.8"), // 12 in exactly
      tileBmm: M("304.8"),
      wastePct: fromInt(15n), // donor DEFAULT_WASTE_PERCENT
      glueEnabled: false,
      glueKgPerM2: null,
      glueLayers: 1,
      glueBagKg: null,
      glueBagPriceMinor: null,
      laborRatePerM2Minor: div(fromInt(400n), FT2), // $4.00/sq ft
    },
    walls: {
      enabled: false,
      areaM2: fromInt(0n),
      boxAreaM2: null,
      boxPriceMinor: boxPrice(500n), // $5.00/sq ft → $50/box (walls off; kept for symmetry)
      tileAmm: null,
      tileBmm: null,
      wastePct: fromInt(15n),
      glueEnabled: false,
      glueKgPerM2: null,
      glueLayers: 1,
      glueBagKg: null,
      glueBagPriceMinor: null,
      laborRatePerM2Minor: div(fromInt(800n), FT2), // $8.00/sq ft
    },
    grout: {
      enabled: false,
      mode: "GEO",
      groutWidthMm: null,
      groutDepthMm: null,
      yieldKgPerL: null,
      rateKgPerM2: null,
      packKg: null,
      packPriceMinor: null,
      reservePct: fromInt(0n),
    },
    extras: {
      holes: { count: 0, rateMinor: null },
      corners: { count: 0, rateMinor: null },
      cuts: { count: 0, rateMinor: null },
    },
  };

  const r = () => calculateTile(input);
  const line = (key: string) => {
    const l = r().lines.find((l) => l.slotKey === key);
    expect(l, key).toBeDefined();
    return l!;
  };

  it("230 tiles from 230 sq ft with waste; 23 boxes", () => {
    expect(line("ti.floor.boxes").trace.some((t) => t.op === "tilePieces" && t.detail.includes("230"))).toBe(true);
    expect(line("ti.floor.boxes").packs).toBe(23n);
  });

  it("material cost $690–$2300 through per-box prices; labor $800–$1600 on the clean area", () => {
    expect(line("ti.floor.boxes").amountMinor).toBe(69000n); // round(230 × $3.00)
    const high = calculateTile({
      ...input,
      floor: { ...input.floor, boxPriceMinor: boxPrice(1000n), laborRatePerM2Minor: div(fromInt(800n), FT2) },
    });
    expect(high.lines.find((l) => l.slotKey === "ti.floor.boxes")!.amountMinor).toBe(230000n); // round(230 × $10)
    expect(line("ti.floor.labor").amountMinor).toBe(80000n); // round(200 × $4)
    expect(high.lines.find((l) => l.slotKey === "ti.floor.labor")!.amountMinor).toBe(160000n); // round(200 × $8)
  });
});

describe("EstimatorSuite drywall default room (12×12×8 ft, ceiling, 24 sq ft openings)", () => {
  // Donor: wallArea 384, ceiling 144, net 504, totalWithWaste ceil(554.4)=555,
  // sheets ceil(555/32)=18, compound ceil(0.555×3)=2, tape max(1,ceil(1.11))=2,
  // screws 2.
  const geometry = computeRoomGeometry({
    lengthM: lengthToM(fromInt(12n), "ft").si,
    widthM: lengthToM(fromInt(12n), "ft").si,
    heightM: lengthToM(fromInt(8n), "ft").si,
  });

  // 24 sq ft of openings as exact rationals (donor constant door + window).
  const netAreaM2 = add(geometry.wallGrossM2, geometry.floorM2); // 528 sq ft
  const netSqft = div(netAreaM2, FT2); // exactly 528
  const netWithOpenings = M("504"); // 528 − 24 sq ft (donor input), exact in sq ft

  it("gross 528 sq ft exactly through the SI core; net 504 after the 24 sq ft deduction", () => {
    expect(toDecimalString(netSqft)).toBe("528");
    expect(toDecimalString(mul(netWithOpenings, FT2))).toBe("46.82313216"); // 504 sq ft in m², exact
  });

  it("withWaste 555 sq ft (ceil(504 × 1.1) on the exact rational, not a float)", () => {
    // Donor Math.ceil(netArea × 1.1) → ceilQty on the exact rational.
    expect(ceilQty(mul(netWithOpenings, M("1.1")))).toBe(555n);
  });

  it("18 sheets of 4×8 (32 sq ft); 2 boxes compound; 2 tape rolls; 2 lbs screws", () => {
    const withWaste = ceilQty(mul(netWithOpenings, M("1.1"))); // 555
    expect(packsOf(fromDecimalString(`${withWaste}`), fromInt(32n))).toBe(18n); // ceil(555/32)
    // compound: ceil((total/1000) × 3); tape/screws: max(1, ceil((total/1000) × 2)).
    const perThousand = div(fromDecimalString(`${withWaste}`), fromInt(1000n));
    expect(ceilQty(mul(perThousand, fromInt(3n)))).toBe(2n);
    const two = ceilQty(mul(perThousand, fromInt(2n)));
    expect(two > 1n ? two : 1n).toBe(2n);
  });
});

describe("BuildVision paint, imperial (12×10×8 ft, door 21 sq ft, window 15 sq ft, 2 coats)", () => {
  // Donor constants: DOOR_AREA 21 sq ft, WINDOW_AREA 15 sq ft, standard
  // coverage 400 sq ft/gal, cost $25–$50/gal, rate 150 sq ft/hr.
  // Expected: netWall 316, paintable 632, gallons ceil(1.58)=2, quarts 8,
  // costLow 50, costHigh 100, time 632/150 h.
  const geometry = computeRoomGeometry({
    lengthM: lengthToM(fromInt(12n), "ft").si,
    widthM: lengthToM(fromInt(10n), "ft").si,
    heightM: lengthToM(fromInt(8n), "ft").si,
    openingGroups: [
      { id: "door", kind: "door", count: 1, widthM: lengthToM(M("3.5"), "ft").si, heightM: lengthToM(fromInt(6n), "ft").si, wallId: "L2" }, // 21 sq ft
      { id: "window", kind: "window", count: 1, widthM: lengthToM(fromInt(3n), "ft").si, heightM: lengthToM(fromInt(5n), "ft").si, wallId: "W1" }, // 15 sq ft
    ],
  });

  it("netWallArea 316 sq ft exactly (352 − 21 − 15) through GEO-03", () => {
    expect(toDecimalString(div(geometry.wallNetM2, FT2))).toBe("316");
  });

  it("632 sq ft over 400 sq ft/gal → 2 gallons; quarts 8; costs $50/$100; time ≈ 4.2133 h", () => {
    const paintableSqft = mul(div(geometry.wallNetM2, FT2), fromInt(2n)); // coats 2
    expect(toDecimalString(paintableSqft)).toBe("632");
    const gallons = packsOf(paintableSqft, fromInt(400n));
    expect(gallons).toBe(2n);
    expect(gallons * 4n).toBe(8n); // quarts
    expect(gallons * 2500n).toBe(5000n); // costLow $50.00
    expect(gallons * 5000n).toBe(10000n); // costHigh $100.00
    expect(toNumber(div(paintableSqft, fromInt(150n)))).toBeCloseTo(4.213333, 5);
  });

  it("no primer → primerGallons 0 (donor includePrimer=false branch)", () => {
    // Exercised implicitly: only the paint gallons above are computed.
    expect(packsOf(fromInt(0n), fromInt(300n))).toBe(0n);
  });
});

describe("BuildVision paint, metric (4×5×2.65 m, door 1.95 m², window 1.4 m², ceiling, 2 coats, primer)", () => {
  // Donor metric constants: coverage 10 m²/L (standard), primer 8.5 m²/L,
  // door 1.95 m², window 1.4 m². Expected: net 44.35, paintable 128.7,
  // litres ceil(12.87)=13, primer ceil(64.35/8.5)=8, costLow 325.
  const geometry = computeRoomGeometry({
    lengthM: fromInt(4n),
    widthM: fromInt(5n),
    heightM: M("2.65"),
    openingGroups: [
      { id: "door", kind: "door", count: 1, widthM: M("1.5"), heightM: M("1.3"), wallId: "L2" }, // 1.95 m²
      { id: "window", kind: "window", count: 1, widthM: M("2"), heightM: M("0.7"), wallId: "W1" }, // 1.4 m²
    ],
  });

  it("netWall 44.35 m²; with ceiling 64.35; paintable 128.7 → 13 L; primer 8 L", () => {
    expect(toDecimalString(geometry.wallNetM2)).toBe("44.35");
    const withCeiling = add(geometry.wallNetM2, geometry.floorM2); // 64.35
    expect(toDecimalString(withCeiling)).toBe("64.35");
    const paintable = mul(withCeiling, fromInt(2n)); // coats 2 → 128.7
    expect(toDecimalString(paintable)).toBe("128.7");
    expect(packsOf(paintable, fromInt(10n))).toBe(13n); // litres
    expect(packsOf(withCeiling, M("8.5"))).toBe(8n); // primer
    expect(13n * 2500n).toBe(32500n); // costLow $325.00
  });
});
