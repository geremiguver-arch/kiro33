import { describe, expect, it } from "vitest";
import { calculatePlaster, type PlasterInput } from "./calc";
import { computeRoomGeometry } from "./geometry";
import { fromDecimalString, fromInt, toDecimalString } from "./rational";

const M = fromDecimalString;

/** PL-T01 mix parameters (options off by default). */
const base: PlasterInput = {
  areaM2: M("24"),
  layerMm: M("20"),
  layerCount: 1,
  qKgPerM2PerMm: M("1.5"),
  bagKg: M("30"),
  bagPriceMinor: fromInt(65000n),
  reservePct: fromInt(10n),
  laborRatePerM2Minor: fromInt(85000n),
  laborCoef: fromInt(1n),
};

/** GEO-T02: 4 × 6 × 2.7 m, the 4 m wall panoramic → wallNet = 43.2 m². */
const geoT02 = computeRoomGeometry({
  lengthM: fromInt(4n),
  widthM: fromInt(6n),
  heightM: M("2.7"),
  panoramicWalls: ["L1"],
});

const line = (r: ReturnType<typeof calculatePlaster>, key: string) => {
  const l = r.lines.find((l) => l.slotKey === key);
  expect(l, `line ${key}`).toBeDefined();
  return l!;
};

describe("PL-T03 (TZ §5.1): primer, beacons, mesh on the 43.2 m² panorama room", () => {
  const input: PlasterInput = {
    ...base,
    areaM2: geoT02.wallNetM2,
    primer: {
      enabled: true,
      rateLPerM2: M("0.15"),
      layers: 2,
      packL: fromInt(5n),
      packPriceMinor: fromInt(40000n), // 400.00
    },
    beacons: {
      enabled: true,
      stepM: M("1.5"),
      beaconLengthM: fromInt(3n),
      reservePct: fromInt(0n),
      pricePerPieceMinor: fromInt(10000n), // 100.00
      walls: geoT02.walls.map((w) => ({ widthM: w.lengthM, rawWallM2: w.rawWallM2, panoramic: w.panoramic })),
      heightM: M("2.7"),
    },
    mesh: {
      enabled: true,
      reservePct: fromInt(10n),
      soldByRoll: true,
      rollM2: fromInt(10n),
      priceMinor: fromInt(50000n), // 500.00
    },
  };

  it("primer: 43.2 × 0.15 × 2 = 12.96 L → 3 packs of 5 L = 1200", () => {
    const r = calculatePlaster(input);
    expect(r.errors).toHaveLength(0);
    const primer = line(r, "pl.primer");
    expect(toDecimalString(primer.qtyExact!)).toBe("12.96");
    expect(primer.packs).toBe(3n);
    expect(primer.amountMinor).toBe(120000n);
    expect(primer.status).toBe("complete");
  });

  it("beacons: three workable walls 4+6+6 m → (4+5+5) × 1 = 14 pcs = 1400; panorama excluded", () => {
    const r = calculatePlaster(input);
    const beacons = line(r, "pl.beacons");
    expect(beacons.qtyExact).toEqual(fromInt(14n));
    expect(beacons.packs).toBe(14n);
    expect(beacons.amountMinor).toBe(140000n);
    expect(beacons.trace.some((t) => t.op === "beaconBase" && t.detail.includes("14"))).toBe(true);
  });

  it("mesh: 43.2 × 1.1 = 47.52 m² → 5 rolls of 10 m² = 2500", () => {
    const r = calculatePlaster(input);
    const mesh = line(r, "pl.mesh");
    expect(toDecimalString(mesh.qtyExact!)).toBe("47.52");
    expect(mesh.packs).toBe(5n);
    expect(mesh.amountMinor).toBe(250000n);
  });

  it("disabled options create no lines (§5)", () => {
    const r = calculatePlaster({ ...base });
    expect(r.lines.map((l) => l.slotKey)).toEqual(["pl.mix.bags", "pl.labor"]);
  });

  it("mesh sold by m² passes the physical area without roll rounding (TZ §5.1)", () => {
    const r = calculatePlaster({
      ...input,
      mesh: { enabled: true, reservePct: fromInt(10n), soldByRoll: false, rollM2: null, priceMinor: fromInt(5000n) },
    });
    const mesh = line(r, "pl.mesh");
    expect(toDecimalString(mesh.qtyExact!)).toBe("47.52");
    expect(mesh.packs).toBeNull();
    expect(mesh.amountMinor).toBe(237600n); // 47.52 × 50.00 minor
  });
});

describe("delivery and lifting (TZ §5.1)", () => {
  it("fixed delivery and per-bag lifting join their own groups", () => {
    const r = calculatePlaster({
      ...base,
      delivery: { enabled: true, amountMinor: fromInt(50000n) },
      lifting: { enabled: true, mode: "PER_BAG", amountMinor: null, pricePerBagMinor: fromInt(1500n) },
    });
    const delivery = line(r, "pl.delivery");
    expect(delivery.groupId).toBe("DELIVERY");
    expect(delivery.amountMinor).toBe(50000n);
    const lifting = line(r, "pl.lifting");
    expect(lifting.groupId).toBe("LIFTING");
    expect(lifting.packs).toBe(27n); // follows bagsToBuy
    expect(lifting.amountMinor).toBe(40500n); // 27 × 15.00 minor
  });

  it("unknown fixed delivery keeps the line incomplete (N-04)", () => {
    const r = calculatePlaster({ ...base, delivery: { enabled: true, amountMinor: null } });
    const delivery = line(r, "pl.delivery");
    expect(delivery.amountMinor).toBeNull();
    expect(delivery.status).toBe("incomplete");
  });

  it("explicitly chosen fixed costs remain at A = 0 (N-04); area options zero out", () => {
    const r = calculatePlaster({
      ...base,
      areaM2: fromInt(0n),
      primer: { enabled: true, rateLPerM2: M("0.15"), layers: 2, packL: fromInt(5n), packPriceMinor: fromInt(40000n) },
      beacons: { enabled: true, stepM: M("1.5"), beaconLengthM: fromInt(3n), reservePct: fromInt(0n), pricePerPieceMinor: fromInt(10000n), manualCount: 10 },
      mesh: { enabled: true, reservePct: fromInt(0n), soldByRoll: true, rollM2: fromInt(10n), priceMinor: fromInt(50000n) },
      delivery: { enabled: true, amountMinor: fromInt(50000n) },
      lifting: { enabled: true, mode: "FIXED", amountMinor: fromInt(20000n), pricePerBagMinor: null },
    });
    expect(line(r, "pl.primer").status).toBe("zero");
    expect(line(r, "pl.beacons").status).toBe("zero");
    expect(line(r, "pl.mesh").status).toBe("zero");
    expect(line(r, "pl.delivery").amountMinor).toBe(50000n);
    expect(line(r, "pl.lifting").amountMinor).toBe(20000n);
  });
});

describe("beacons with area-only input (TZ §5.1)", () => {
  it("no geometry and no manual count → warning, no beacons line", () => {
    const r = calculatePlaster({
      ...base,
      beacons: { enabled: true, stepM: M("1.5"), beaconLengthM: fromInt(3n), reservePct: fromInt(0n), pricePerPieceMinor: fromInt(10000n) },
    });
    expect(r.warnings.some((w) => w.code === "BEACONS_NOT_COMPUTED")).toBe(true);
    expect(r.lines.some((l) => l.slotKey === "pl.beacons")).toBe(false);
  });

  it("a manual count overrides the missing geometry", () => {
    const r = calculatePlaster({
      ...base,
      beacons: { enabled: true, stepM: null, beaconLengthM: null, reservePct: fromInt(10n), pricePerPieceMinor: fromInt(10000n), manualCount: 10 },
    });
    const beacons = line(r, "pl.beacons");
    expect(beacons.packs).toBe(11n); // ceil(10 × 1.1)
    expect(beacons.amountMinor).toBe(110000n);
  });

  it("a beacon reserve applies before the single ceil (TZ §5.1)", () => {
    const r = calculatePlaster({
      ...base,
      beacons: {
        enabled: true,
        stepM: M("1.5"),
        beaconLengthM: fromInt(3n),
        reservePct: fromInt(10n),
        pricePerPieceMinor: fromInt(10000n),
        walls: geoT02.walls.map((w) => ({ widthM: w.lengthM, rawWallM2: w.rawWallM2, panoramic: w.panoramic })),
        heightM: M("2.7"),
      },
    });
    const beacons = line(r, "pl.beacons");
    expect(beacons.packs).toBe(16n); // ceil(14 × 1.1) = ceil(15.4)
  });
});

describe("option errors and warnings (N-03, N-04, §5.1)", () => {
  it("unknown primer price keeps the packs, amount null, line incomplete", () => {
    const r = calculatePlaster({
      ...base,
      primer: { enabled: true, rateLPerM2: M("0.15"), layers: 2, packL: fromInt(5n), packPriceMinor: null },
    });
    const primer = line(r, "pl.primer");
    expect(primer.packs).toBe(2n); // 24 × 0.15 × 2 = 7.2 L → ceil(7.2/5) = 2
    expect(primer.amountMinor).toBeNull();
    expect(primer.status).toBe("incomplete");
  });

  it("missing primer pack size is an explicit error (N-04)", () => {
    const r = calculatePlaster({
      ...base,
      primer: { enabled: true, rateLPerM2: M("0.15"), layers: 2, packL: null, packPriceMinor: fromInt(40000n) },
    });
    expect(r.errors.some((e) => e.code === "PRIMER_PACK_MISSING")).toBe(true);
    expect(line(r, "pl.primer").amountMinor).toBeNull();
  });

  it("mesh sold by rolls without a roll size is an explicit error (N-04)", () => {
    const r = calculatePlaster({
      ...base,
      mesh: { enabled: true, reservePct: fromInt(0n), soldByRoll: true, rollM2: null, priceMinor: fromInt(50000n) },
    });
    expect(r.errors.some((e) => e.code === "MESH_ROLL_MISSING")).toBe(true);
    expect(line(r, "pl.mesh").amountMinor).toBeNull();
  });

  it("negative option values produce errors, not crashes (N-03)", () => {
    const r = calculatePlaster({
      ...base,
      primer: { enabled: true, rateLPerM2: M("-0.15"), layers: 2, packL: fromInt(-5n), packPriceMinor: fromInt(-40000n) },
      beacons: { enabled: true, stepM: M("-1.5"), beaconLengthM: fromInt(-3n), reservePct: fromInt(0n), pricePerPieceMinor: fromInt(-10000n), manualCount: 5 },
      mesh: { enabled: true, reservePct: fromInt(-10n), soldByRoll: true, rollM2: fromInt(-10n), priceMinor: fromInt(-50000n) },
      delivery: { enabled: true, amountMinor: fromInt(-50000n) },
      lifting: { enabled: true, mode: "PER_BAG", amountMinor: null, pricePerBagMinor: fromInt(-1500n) },
    });
    expect(r.errors.some((e) => e.code === "PRIMER_RATE_NEGATIVE")).toBe(true);
    expect(r.errors.some((e) => e.code === "PRICE_NEGATIVE")).toBe(true);
    expect(r.errors.some((e) => e.code === "BEACON_STEP_INVALID")).toBe(true);
    expect(r.errors.some((e) => e.code === "MESH_ROLL_INVALID")).toBe(true);
    expect(r.errors.some((e) => e.code === "COST_NEGATIVE")).toBe(true);
    // No exception raised — the invalid lines are incomplete instead.
    expect(line(r, "pl.primer").amountMinor).toBeNull();
  });

  it("layer thickness above the 50 mm hint threshold warns, not blocks (§5.1)", () => {
    const r = calculatePlaster({ ...base, layerMm: M("60") });
    expect(r.warnings.some((w) => w.code === "LAYER_THICKNESS_HIGH")).toBe(true);
    // 24 × 60 × 1.5 = 2160 kg → 72 / ceil(2376/30) = 80 bags.
    expect(line(r, "pl.mix.bags").packs).toBe(80n);
  });

  it("layerCount 0 or 31 is a validation error (N-03)", () => {
    expect(calculatePlaster({ ...base, layerCount: 0 }).errors.some((e) => e.code === "LAYER_COUNT_OUT_OF_RANGE")).toBe(true);
    expect(calculatePlaster({ ...base, layerCount: 31 }).errors.some((e) => e.code === "LAYER_COUNT_OUT_OF_RANGE")).toBe(true);
    expect(calculatePlaster({ ...base, layerCount: 30 }).errors).toHaveLength(0);
  });
});
