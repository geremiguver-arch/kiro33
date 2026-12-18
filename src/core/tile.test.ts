import { describe, expect, it } from "vitest";
import { calculateTile, TILE_DEFAULT_WASTE_PCT, type TileInput, type TileSurfaceInput } from "./tile";
import { computeRoomGeometry } from "./geometry";
import { type Rat, fromDecimalString, fromInt, mul, toDecimalString, div, toNumber } from "./rational";
import { RAT_FACTORS } from "./units";

const M = fromDecimalString;
const FT2 = RAT_FACTORS.ft2ToM2;

/** Disabled surface with a zero area. */
const off: TileSurfaceInput = {
  enabled: false,
  areaM2: fromInt(0n),
  boxAreaM2: null,
  boxPriceMinor: null,
  tileAmm: null,
  tileBmm: null,
  wastePct: fromInt(15n),
  glueEnabled: false,
  glueKgPerM2: null,
  glueLayers: 1,
  glueBagKg: null,
  glueBagPriceMinor: null,
  laborRatePerM2Minor: null,
};

function makeInput(overrides: {
  floor?: Partial<Omit<TileSurfaceInput, "enabled" | "areaM2">> & { areaM2: Rat };
  walls?: Partial<Omit<TileSurfaceInput, "enabled" | "areaM2">> & { areaM2: Rat };
  grout?: Partial<TileInput["grout"]>;
}): TileInput {
  return {
    floor: { ...off, enabled: true, ...overrides.floor },
    walls: { ...off, ...overrides.walls },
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
      ...overrides.grout,
    },
    extras: {
      holes: { count: 0, rateMinor: null },
      corners: { count: 0, rateMinor: null },
      cuts: { count: 0, rateMinor: null },
    },
  };
}

const line = (r: ReturnType<typeof calculateTile>, key: string) => {
  const l = r.lines.find((l) => l.slotKey === key);
  expect(l, `line ${key}`).toBeDefined();
  return l!;
};

describe("TI-T01, floor (TZ §5.2): 24 m², 600×600, box 1.44 m² × 1800, glue 4 kg/m², grout w=3 d=8 yield=1.6", () => {
  const input = makeInput({
    floor: {
      areaM2: M("24"),
      boxAreaM2: M("1.44"),
      boxPriceMinor: fromInt(180000n), // 1800.00
      tileAmm: fromInt(600n),
      tileBmm: fromInt(600n),
      glueEnabled: true,
      glueKgPerM2: fromInt(4n),
      glueLayers: 1,
      glueBagKg: fromInt(25n),
      glueBagPriceMinor: fromInt(60000n), // 600.00
      laborRatePerM2Minor: fromInt(90000n), // 900.00
    },
    grout: {
      enabled: true,
      mode: "GEO",
      groutWidthMm: fromInt(3n),
      groutDepthMm: fromInt(8n),
      yieldKgPerL: M("1.6"),
      packKg: fromInt(2n),
      packPriceMinor: fromInt(50000n), // 500.00
      reservePct: fromInt(0n),
    },
  });

  it("coverage 27.6 m² → 77 pieces, 20 boxes = 36000; glue 96 kg → 4 bags = 2400", () => {
    const r = calculateTile(input);
    expect(r.errors).toHaveLength(0);
    const boxes = line(r, "ti.floor.boxes");
    expect(toDecimalString(boxes.qtyExact!)).toBe("27.6"); // 24 × 1.15
    expect(boxes.trace.some((t) => t.op === "tilePieces" && t.detail.includes("77"))).toBe(true);
    expect(boxes.packs).toBe(20n);
    expect(boxes.amountMinor).toBe(3600000n);

    const glue = line(r, "ti.floor.glue");
    expect(toDecimalString(glue.qtyExact!)).toBe("96"); // clean area, no waste
    expect(glue.packs).toBe(4n);
    expect(glue.amountMinor).toBe(240000n); // 4 × 600.00 minor
  });

  it("grout: jointL ≈ 1.905695 L, ≈ 3.049113 kg → 2 packs of 2 kg = 1000", () => {
    const r = calculateTile(input);
    const grout = line(r, "ti.grout");
    // Exact: 24 × 8 × 3609 / 363609 = 692928/363609 L; × 1.6 kg/L.
    expect(toNumber(grout.qtyExact!)).toBeCloseTo(3.049113, 5);
    expect(grout.packs).toBe(2n);
    expect(grout.amountMinor).toBe(100000n); // 2 × 500.00 minor
  });

  it("labor uses the clean area: 24 m² × 900 = 21600; total 61000", () => {
    const r = calculateTile(input);
    const labor = line(r, "ti.floor.labor");
    expect(toDecimalString(labor.qtyExact!)).toBe("24");
    expect(labor.amountMinor).toBe(2160000n); // 24 × 900.00 minor
    const s = r.lines.reduce((acc, l) => acc + (l.amountMinor ?? 0n), 0n);
    expect(s).toBe(6100000n); // 61000.00 in minor
  });

  it("the tile reserve does not enlarge glue, grout or labor (waste 0 vs 15)", () => {
    const noWaste = calculateTile({ ...input, floor: { ...input.floor, wastePct: fromInt(0n) } });
    for (const key of ["ti.floor.glue", "ti.grout", "ti.floor.labor"]) {
      expect(line(noWaste, key).qtyExact).toEqual(line(calculateTile(input), key).qtyExact);
      expect(line(noWaste, key).amountMinor).toEqual(line(calculateTile(input), key).amountMinor);
    }
    // ...but the purchase does shrink:
    expect(line(noWaste, "ti.floor.boxes").packs).toBe(17n); // ceil(24/1.44)
  });
});

describe("TI-T02, walls (TZ §5.2): GEO-T03 room, A = 36.42 m², 2 holes × 300", () => {
  // 4 × 6 × 2.7 m, panorama wall 4 m, two doors on L2, one window on W1.
  const geometry = computeRoomGeometry({
    lengthM: fromInt(4n),
    widthM: fromInt(6n),
    heightM: M("2.7"),
    panoramicWalls: ["L1"],
    openingGroups: [
      {
        id: "doors",
        kind: "door",
        count: 2,
        widthM: M("0.9"),
        heightM: M("2.1"),
        wallId: "L2",
      },
      {
        id: "window",
        kind: "window",
        count: 1,
        widthM: M("2"),
        heightM: M("1.5"),
        wallId: "W1",
      },
    ],
  });

  const input = makeInput({
    walls: {
      areaM2: geometry.wallNetM2, // deductions from GEO-03, never recomputed
      boxAreaM2: M("1.44"),
      boxPriceMinor: fromInt(180000n),
      tileAmm: fromInt(600n),
      tileBmm: fromInt(600n),
      glueEnabled: true,
      glueKgPerM2: fromInt(4n),
      glueLayers: 1,
      glueBagKg: fromInt(25n),
      glueBagPriceMinor: fromInt(60000n),
      laborRatePerM2Minor: fromInt(120000n), // 1200.00
    },
  });

  it("A = 36.42; 41.883 m² with reserve → 30 boxes = 54000; glue 145.68 kg → 6 bags = 3600", () => {
    expect(toDecimalString(geometry.wallNetM2)).toBe("36.42");
    const r = calculateTile(input);
    expect(r.errors).toHaveLength(0);
    const boxes = line(r, "ti.walls.boxes");
    expect(toDecimalString(boxes.qtyExact!)).toBe("41.883");
    expect(boxes.packs).toBe(30n);
    expect(boxes.amountMinor).toBe(5400000n);
    const glue = line(r, "ti.walls.glue");
    expect(toDecimalString(glue.qtyExact!)).toBe("145.68");
    expect(glue.packs).toBe(6n);
    expect(glue.amountMinor).toBe(360000n); // 6 × 600.00 minor
  });

  it("labor 36.42 × 1200 = 43704; two holes × 300 = 600; walls total 101904", () => {
    const withHoles: TileInput = {
      ...input,
      extras: { ...input.extras, holes: { count: 2, rateMinor: fromInt(30000n) } },
    };
    const r = calculateTile(withHoles);
    const labor = line(r, "ti.walls.labor");
    expect(labor.amountMinor).toBe(4370400n); // 36.42 × 1200.00 minor
    const holes = line(r, "ti.holes");
    expect(holes.amountMinor).toBe(60000n);
    const s = r.lines.reduce((acc, l) => acc + (l.amountMinor ?? 0n), 0n);
    expect(s).toBe(10190400n); // 101904.00 in minor
  });

  it("a zero hole count produces no line (TZ §5.2)", () => {
    const r = calculateTile(input);
    expect(r.lines.some((l) => l.slotKey === "ti.holes")).toBe(false);
  });
});

describe("TI-T05-US, floor in imperial (TZ §5.2): 120 sq ft, 12×12 in, 15 sq ft box × $32.50, glue 0.6 lb/sq ft, $5.75/sq ft", () => {
  const input = makeInput({
    floor: {
      areaM2: mul(fromInt(120n), FT2), // exact 120 sq ft
      boxAreaM2: mul(fromInt(15n), FT2), // 15 sq ft per box
      boxPriceMinor: fromInt(3250n), // $32.50
      tileAmm: M("304.8"), // 12 in exactly
      tileBmm: M("304.8"),
      glueEnabled: true,
      // 0.6 lb/sq ft converted exactly through N-01 factors.
      glueKgPerM2: div(mul(M("0.6"), RAT_FACTORS.lbToKg), FT2),
      glueLayers: 1,
      glueBagKg: mul(fromInt(50n), RAT_FACTORS.lbToKg), // 50 lb
      glueBagPriceMinor: fromInt(2900n), // $29.00
      laborRatePerM2Minor: div(fromInt(575n), FT2), // $5.75/sq ft
    },
  });

  it("coverage 138 sq ft → 138 pieces, 10 boxes = $325.00; glue → 2 bags = $58.00; labor $690.00; total $1073.00", () => {
    const r = calculateTile(input);
    expect(r.errors).toHaveLength(0);
    const boxes = line(r, "ti.floor.boxes");
    expect(boxes.trace.some((t) => t.op === "tilePieces" && t.detail.includes("138"))).toBe(true);
    expect(boxes.packs).toBe(10n);
    expect(boxes.amountMinor).toBe(32500n);
    const glue = line(r, "ti.floor.glue");
    expect(glue.packs).toBe(2n);
    expect(glue.amountMinor).toBe(5800n);
    const labor = line(r, "ti.floor.labor");
    expect(labor.amountMinor).toBe(69000n);
    const s = r.lines.reduce((acc, l) => acc + (l.amountMinor ?? 0n), 0n);
    expect(s).toBe(107300n);
  });
});

describe("TI-T06-PL, floor (TZ §5.2): 12 m², 600×600, box 1.44 × 80, glue 4 kg/m² (customer-supplied, price 0), 70/m²", () => {
  const input = makeInput({
    floor: {
      areaM2: fromInt(12n),
      boxAreaM2: M("1.44"),
      boxPriceMinor: fromInt(8000n), // 80.00
      tileAmm: fromInt(600n),
      tileBmm: fromInt(600n),
      glueEnabled: true,
      glueKgPerM2: fromInt(4n),
      glueLayers: 1,
      glueBagKg: fromInt(25n),
      glueBagPriceMinor: fromInt(0n), // explicitly free of charge (N-04)
      laborRatePerM2Minor: fromInt(7000n), // 70.00
    },
  });

  it("13.8 m² → 39 pieces, 10 boxes = 800; glue 48 kg → 2 bags, price 0 → complete; total 1640", () => {
    const r = calculateTile(input);
    expect(r.errors).toHaveLength(0);
    const boxes = line(r, "ti.floor.boxes");
    expect(boxes.trace.some((t) => t.op === "tilePieces" && t.detail.includes("39"))).toBe(true);
    expect(boxes.packs).toBe(10n);
    expect(boxes.amountMinor).toBe(80000n);
    const glue = line(r, "ti.floor.glue");
    expect(glue.packs).toBe(2n);
    expect(glue.amountMinor).toBe(0n); // explicit zero price, "no charge"
    expect(glue.status).toBe("complete");
    const s = r.lines.reduce((acc, l) => acc + (l.amountMinor ?? 0n), 0n);
    expect(s).toBe(164000n);
  });
});

describe("TI-T03 edge cases (TZ §5.2): exact box boundaries and invalid grout width", () => {
  const surface = (area: string) =>
    makeInput({
      floor: { areaM2: M(area), boxAreaM2: M("1.44"), boxPriceMinor: fromInt(1000n), wastePct: fromInt(0n) },
    });

  it("1.44/1.44 = 1 box; 1.440001/1.44 → 2 boxes", () => {
    expect(line(calculateTile(surface("1.44")), "ti.floor.boxes").packs).toBe(1n);
    expect(line(calculateTile(surface("1.440001")), "ti.floor.boxes").packs).toBe(2n);
  });

  it("zero joint width in the geometric mode is a line error; labor still computes", () => {
    const r = calculateTile(
      makeInput({
        floor: {
          areaM2: M("24"),
          boxAreaM2: M("1.44"),
          boxPriceMinor: fromInt(180000n),
          laborRatePerM2Minor: fromInt(90000n),
        },
        grout: {
          enabled: true,
          mode: "GEO",
          groutWidthMm: fromInt(0n),
          groutDepthMm: fromInt(8n),
          yieldKgPerL: M("1.6"),
          packKg: fromInt(2n),
          packPriceMinor: fromInt(50000n),
          reservePct: fromInt(0n),
        },
      }),
    );
    expect(r.errors.some((e) => e.code === "GROUT_WIDTH_INVALID" || e.code === "GROUT_PARAMS_MISSING")).toBe(true);
    const grout = line(r, "ti.grout");
    expect(grout.amountMinor).toBeNull();
    expect(grout.status).toBe("incomplete");
    const labor = line(r, "ti.floor.labor");
    expect(labor.amountMinor).toBe(2160000n); // independent of grout
  });
});

describe("N-04 and N-03 edge cases for tile", () => {
  it("unknown box price keeps the quantity, amount null, line incomplete", () => {
    const r = calculateTile(makeInput({ floor: { areaM2: M("10"), boxAreaM2: M("1.44"), boxPriceMinor: null } }));
    const boxes = line(r, "ti.floor.boxes");
    expect(boxes.packs).toBe(8n);
    expect(boxes.amountMinor).toBeNull();
    expect(boxes.status).toBe("incomplete");
  });

  it("zero area gives zero lines, no purchase", () => {
    const r = calculateTile(
      makeInput({
        floor: { areaM2: fromInt(0n), boxAreaM2: M("1.44"), boxPriceMinor: fromInt(1000n), glueEnabled: true, glueKgPerM2: fromInt(4n), glueBagKg: fromInt(25n) },
      }),
    );
    expect(line(r, "ti.floor.boxes").status).toBe("zero");
    expect(line(r, "ti.floor.boxes").packs).toBe(0n);
    expect(line(r, "ti.floor.glue").status).toBe("zero");
    expect(line(r, "ti.floor.labor").status).toBe("zero");
  });

  it("missing box area with a positive area is an explicit error, not a zero (N-04)", () => {
    const r = calculateTile(makeInput({ floor: { areaM2: M("10"), boxAreaM2: null, boxPriceMinor: fromInt(1000n) } }));
    expect(r.errors.some((e) => e.code === "BOX_AREA_MISSING")).toBe(true);
    expect(line(r, "ti.floor.boxes").amountMinor).toBeNull();
  });

  it("negative values produce errors, not crashes (N-03)", () => {
    const r = calculateTile(
      makeInput({
        floor: {
          areaM2: M("10"),
          boxAreaM2: M("1.44"),
          boxPriceMinor: fromInt(-1000n),
          glueEnabled: true,
          glueKgPerM2: fromInt(-4n),
          glueBagKg: fromInt(-25n),
          laborRatePerM2Minor: fromInt(-90000n),
          wastePct: fromInt(-5n),
        },
        grout: { enabled: true, mode: "GEO", groutWidthMm: fromInt(-3n), groutDepthMm: fromInt(-8n), yieldKgPerL: M("-1.6"), packKg: fromInt(-2n), packPriceMinor: fromInt(-50000n), reservePct: fromInt(0n) },
      }),
    );
    expect(r.errors.length).toBeGreaterThan(0);
    expect(r.errors.some((e) => e.code === "PRICE_NEGATIVE")).toBe(true);
    expect(r.errors.some((e) => e.code === "RATE_NEGATIVE")).toBe(true);
    expect(r.errors.some((e) => e.code === "PERCENT_OUT_OF_RANGE")).toBe(true);
    expect(r.errors.some((e) => e.code === "BOX_AREA_INVALID" || e.code === "GLUE_BAG_INVALID" || e.code === "GROUT_PACK_INVALID")).toBe(true);
  });

  it("negative extra counts are errors; zero counts create no lines (N-03)", () => {
    const r = calculateTile({
      ...makeInput({ floor: { areaM2: M("10") } }),
      extras: { holes: { count: -1, rateMinor: fromInt(100n) }, corners: { count: 2, rateMinor: fromInt(200n) }, cuts: { count: 0, rateMinor: null } },
    });
    expect(r.errors.some((e) => e.code === "COUNT_INVALID")).toBe(true);
    expect(r.lines.some((l) => l.slotKey === "ti.holes")).toBe(false);
    expect(line(r, "ti.corners").amountMinor).toBe(400n);
    expect(r.lines.some((l) => l.slotKey === "ti.cuts")).toBe(false);
  });

  it("grout in the rate mode: Q = A × rate; unknown rate is an explicit error (N-04)", () => {
    const ok = calculateTile(
      makeInput({
        floor: { areaM2: M("10"), boxAreaM2: M("1.44"), boxPriceMinor: fromInt(1000n) },
        grout: { enabled: true, mode: "RATE", rateKgPerM2: M("0.5"), packKg: M("2.5"), packPriceMinor: fromInt(30000n), reservePct: fromInt(0n) },
      }),
    );
    expect(ok.errors).toHaveLength(0);
    expect(toDecimalString(line(ok, "ti.grout").qtyExact!)).toBe("5");
    expect(line(ok, "ti.grout").packs).toBe(2n);

    const bad = calculateTile(
      makeInput({
        floor: { areaM2: M("10"), boxAreaM2: M("1.44"), boxPriceMinor: null },
        grout: { enabled: true, mode: "RATE", rateKgPerM2: null, packKg: M("2.5"), packPriceMinor: null, reservePct: fromInt(0n) },
      }),
    );
    expect(bad.errors.some((e) => e.code === "GROUT_RATE_MISSING" || e.code === "GROUT_PARAMS_MISSING")).toBe(true);
    expect(line(bad, "ti.grout").status).toBe("incomplete");
  });

  it("waste default constant is 15 (EstimatorSuite DEFAULT_WASTE_PERCENT)", () => {
    expect(TILE_DEFAULT_WASTE_PCT).toBe("15");
  });
});
