/**
 * Tile calculator (TI, TZ §5.2): floor and walls, glue, grout, extras.
 *
 * Contract (§5): a validated input produces exact quantities, purchase packs
 * packs(Q,U) = ceil(Q/U), estimate group lines, warnings/errors and trace
 * data. Wall deductions are never recomputed here — the calculator consumes
 * computeRoomGeometry output only (wallNetM2).
 *
 * Key separation (TZ §5.2): the tile reserve applies to the purchase
 * coverageTarget = A × (1 + p(wastePct)) — boxes and the piece estimate —
 * but NOT to the installed area: glue, grout and labor are computed from the
 * clean area A. EstimatorSuite DEFAULT_WASTE_PERCENT = 15 is the default.
 *
 * Grout (TI-G): geometric mode f = 1 − a·b/((a+w)(b+w)) — the joint share of
 * a tiled m²; jointL = A × f × d (1 m² × 1 mm = 1 L); kg = jointL × yield.
 * The joint cross-section is assumed full rectangular; edges, bevels and
 * spacers are not distributed separately (documented assumption, SPEC.md).
 * Rate mode: Q = A × rate. Both: target = Q × (1 + p(groutReservePct)),
 * packs(target, packSize). Default reserve 0%.
 */

import {
  type Rat,
  add,
  div,
  fromDecimalString,
  fromInt,
  isZero,
  mul,
  sub,
  toExactQty,
} from "./rational";
import type { CalcError, CalcResult, EstimateLine } from "./calc";
import { packsOf } from "./calc";
import { LIMITS, checkRange } from "./units";
import { type MinorUnit, roundMinor } from "./money";

/** EstimatorSuite packages/calculators/src/data/tile.ts DEFAULT_WASTE_PERCENT. */
export const TILE_DEFAULT_WASTE_PCT = "15";

export interface TileSurfaceInput {
  readonly enabled: boolean;
  /** Clean applicable area in m² (floorM2 / wallNetM2 from GEO-03). */
  readonly areaM2: Rat;
  /** Area of one box in m²; null = not entered (N-04). */
  readonly boxAreaM2: Rat | null;
  /** Price per box; null = unknown price (N-04). */
  readonly boxPriceMinor: Rat | null;
  /** Tile dimensions in mm (a × b) for the piece estimate; null → skipped. */
  readonly tileAmm: Rat | null;
  readonly tileBmm: Rat | null;
  /** Trim/waste percent 0..100; default 15 (EstimatorSuite). */
  readonly wastePct: Rat;
  readonly glueEnabled: boolean;
  /** Adhesive consumption kg/m² (per full application); null = not entered. */
  readonly glueKgPerM2: Rat | null;
  /** Adhesive application layers, integer ≥ 1, default 1. */
  readonly glueLayers: number;
  readonly glueBagKg: Rat | null;
  readonly glueBagPriceMinor: Rat | null;
  /** Labor rate per m² of the CLEAN (installed) area; null = not priced. */
  readonly laborRatePerM2Minor: Rat | null;
}

export interface GroutInput {
  readonly enabled: boolean;
  /** GEO — joint-volume model; RATE — manufacturer rate per m². */
  readonly mode: "GEO" | "RATE";
  /** Joint width w in mm, > 0 (GEO). */
  readonly groutWidthMm: Rat | null;
  /** Filled joint depth d in mm, > 0 (GEO). */
  readonly groutDepthMm: Rat | null;
  /** kg of purchased product per litre of filled joint (GEO). */
  readonly yieldKgPerL: Rat | null;
  /** Rate mode consumption kg/m² (or L/m² semantics kept by the caller). */
  readonly rateKgPerM2: Rat | null;
  readonly packKg: Rat | null;
  readonly packPriceMinor: Rat | null;
  /** 0..100, default 0 (TZ §5.2). */
  readonly reservePct: Rat;
}

export interface TileExtraRate {
  /** Discrete count; 0 → no line at all (TZ §5.2). */
  readonly count: number;
  /** Price per piece; null = unknown price (N-04). */
  readonly rateMinor: Rat | null;
}

export interface TileExtras {
  readonly holes: TileExtraRate;
  readonly corners: TileExtraRate;
  readonly cuts: TileExtraRate;
}

export interface TileInput {
  readonly floor: TileSurfaceInput;
  readonly walls: TileSurfaceInput;
  readonly grout: GroutInput;
  readonly extras: TileExtras;
}

const MM_PER_M = "1000";

/** mm → m exactly. */
function mmToM(mm: Rat): Rat {
  return div(mm, fromDecimalString(MM_PER_M));
}

/** Trace-safe rendering: an exact fraction — repeating decimals are fine. */
function frac(r: Rat): string {
  return `${r.n}/${r.d}`;
}

function checkPct(value: Rat, label: string, errors: CalcError[]): void {
  const range = checkRange(value, fromInt(BigInt(LIMITS.RESERVE_PCT_MAX)), true, label);
  if (!range.ok) errors.push({ code: "PERCENT_OUT_OF_RANGE", message: range.message });
}

interface SurfaceQuantities {
  coverageTarget: Rat;
  tilePieces: bigint | null;
  boxes: bigint | null;
  glueKg: Rat | null;
  glueBags: bigint | null;
  materialAmount: MinorUnit | null;
  glueAmount: MinorUnit | null;
  laborAmount: MinorUnit | null;
  errors: CalcError[];
  warnings: CalcError[];
}

/** One surface (floor or walls): boxes + glue + labor, TZ §5.2. */
function computeSurface(s: TileSurfaceInput): SurfaceQuantities {
  const errors: CalcError[] = [];
  const warnings: CalcError[] = [];

  if (s.boxAreaM2 !== null && s.boxAreaM2.n <= 0n) {
    errors.push({ code: "BOX_AREA_INVALID", message: "box area must be positive (N-03)" });
  }
  if (s.boxPriceMinor !== null && s.boxPriceMinor.n < 0n) {
    errors.push({ code: "PRICE_NEGATIVE", message: "box price must not be negative" });
  }
  if (s.glueKgPerM2 !== null && s.glueKgPerM2.n < 0n) {
    errors.push({ code: "RATE_NEGATIVE", message: "glue consumption must not be negative" });
  }
  if (s.glueBagKg !== null && s.glueBagKg.n <= 0n) {
    errors.push({ code: "GLUE_BAG_INVALID", message: "glue bag size must be positive (N-03)" });
  }
  if (s.glueBagPriceMinor !== null && s.glueBagPriceMinor.n < 0n) {
    errors.push({ code: "PRICE_NEGATIVE", message: "glue price must not be negative" });
  }
  if (s.laborRatePerM2Minor !== null && s.laborRatePerM2Minor.n < 0n) {
    errors.push({ code: "RATE_NEGATIVE", message: "labor rate must not be negative" });
  }
  if (s.glueLayers < 1 || !Number.isInteger(s.glueLayers)) {
    errors.push({ code: "LAYER_COUNT_OUT_OF_RANGE", message: "glue layers must be an integer ≥ 1" });
  }
  checkPct(s.wastePct, "tile waste percent", errors);

  const zeroArea = isZero(s.areaM2);

  // Purchase coverage includes the reserve; installed area does not (§5.2).
  const waste = div(s.wastePct, fromInt(100n));
  const coverageTarget = zeroArea ? s.areaM2 : mul(s.areaM2, add(fromInt(1n), waste));

  const boxOk = s.boxAreaM2 !== null && s.boxAreaM2.n > 0n;
  const boxes: bigint | null = zeroArea || !boxOk ? (zeroArea ? 0n : null) : packsOf(coverageTarget, s.boxAreaM2);
  if (!zeroArea && !boxOk) {
    errors.push({ code: "BOX_AREA_MISSING", message: "box area is required for a positive area (N-04)" });
  }

  // Piece estimate: packs(coverageTarget, tileArea); skipped without tile dims.
  let tilePieces: bigint | null = null;
  if (!zeroArea && s.tileAmm !== null && s.tileBmm !== null && s.tileAmm.n > 0n && s.tileBmm.n > 0n) {
    const tileArea = mul(mmToM(s.tileAmm), mmToM(s.tileBmm));
    tilePieces = packsOf(coverageTarget, tileArea);
  }

  const boxAmount: MinorUnit | null =
    boxes !== null && s.boxPriceMinor !== null && s.boxPriceMinor.n >= 0n
      ? roundMinor(mul(fromInt(boxes), s.boxPriceMinor))
      : null;

  // Glue: from the CLEAN area, not from coverageTarget (TZ §5.2).
  let glueKg: Rat | null = null;
  let glueBags: bigint | null = null;
  if (s.glueEnabled && !zeroArea) {
    if (s.glueKgPerM2 === null || s.glueKgPerM2.n < 0n) {
      errors.push({ code: "GLUE_RATE_MISSING", message: "glue consumption is required when glue is enabled (N-04)" });
    } else {
      glueKg = mul(s.areaM2, mul(s.glueKgPerM2, fromInt(BigInt(Math.max(1, s.glueLayers)))));
      const bagOk = s.glueBagKg !== null && s.glueBagKg.n > 0n;
      glueBags = bagOk ? packsOf(glueKg, s.glueBagKg) : null;
      if (!bagOk) {
        errors.push({ code: "GLUE_BAG_MISSING", message: "glue bag size is required for a positive area (N-04)" });
      }
    }
  }
  const glueAmount: MinorUnit | null =
    glueBags !== null && s.glueBagPriceMinor !== null && s.glueBagPriceMinor.n >= 0n
      ? roundMinor(mul(fromInt(glueBags), s.glueBagPriceMinor))
      : null;

  // Labor: qty = clean area; the waste factor never enlarges the work (§5.2).
  const laborAmount: MinorUnit | null =
    s.laborRatePerM2Minor !== null && s.laborRatePerM2Minor.n >= 0n
      ? roundMinor(mul(s.areaM2, s.laborRatePerM2Minor))
      : null;

  return {
    coverageTarget,
    tilePieces,
    boxes,
    glueKg,
    glueBags,
    materialAmount: boxAmount,
    glueAmount,
    laborAmount,
    errors,
    warnings,
  };
}

function surfaceLines(
  prefix: "ti.floor" | "ti.walls",
  labelBox: string,
  labelGlue: string,
  labelLabor: string,
  s: TileSurfaceInput,
  q: SurfaceQuantities,
): EstimateLine[] {
  const lines: EstimateLine[] = [];
  const zeroArea = isZero(s.areaM2);

  lines.push({
    slotKey: `${prefix}.boxes`,
    groupId: "MATERIALS",
    labelKey: labelBox,
    qtyExact: q.coverageTarget,
    unit: "m2",
    packs: q.boxes,
    unitPriceExact: s.boxPriceMinor !== null && s.boxPriceMinor.n >= 0n ? toExactQty(s.boxPriceMinor) : null,
    amountMinor: q.materialAmount,
    status: zeroArea ? "zero" : q.materialAmount === null ? "incomplete" : "complete",
    trace: [
      {
        op: "coverageTarget",
        detail: `coverageTarget = A × (1 + p(waste)) = ${frac(q.coverageTarget)} m²`,
        exactValue: frac(q.coverageTarget),
      },
      ...(q.tilePieces !== null
        ? [{ op: "tilePieces", detail: `tilePieces = ceil(coverageTarget / tileArea) = ${q.tilePieces}`, roundedTo: `${q.tilePieces} pcs` }]
        : []),
      ...(q.boxes !== null
        ? [{ op: "boxes", detail: `boxes = packs(coverageTarget, boxArea) = ${q.boxes}`, roundedTo: `${q.boxes} boxes` }]
        : []),
    ],
  });

  if (s.glueEnabled) {
    lines.push({
      slotKey: `${prefix}.glue`,
      groupId: "MATERIALS",
      labelKey: labelGlue,
      qtyExact: q.glueKg,
      unit: "kg",
      packs: q.glueBags,
      unitPriceExact:
        s.glueBagPriceMinor !== null && s.glueBagPriceMinor.n >= 0n
          ? toExactQty(s.glueBagPriceMinor)
          : null,
      amountMinor: q.glueAmount,
      status: zeroArea ? "zero" : q.glueAmount === null ? "incomplete" : "complete",
      trace: q.glueKg
        ? [
            { op: "glueKg", detail: `glueKg = A × rate × layers (clean area) = ${frac(q.glueKg)} kg`, exactValue: frac(q.glueKg) },
            ...(q.glueBags !== null
              ? [{ op: "glueBags", detail: `glueBags = packs(glueKg, bagKg) = ${q.glueBags}`, roundedTo: `${q.glueBags} bags` }]
              : []),
          ]
        : [],
    });
  }

  lines.push({
    slotKey: `${prefix}.labor`,
    groupId: "LABOR",
    labelKey: labelLabor,
    qtyExact: s.areaM2,
    unit: "m2",
    packs: null,
    unitPriceExact:
      s.laborRatePerM2Minor !== null && s.laborRatePerM2Minor.n >= 0n
        ? toExactQty(s.laborRatePerM2Minor)
        : null,
    amountMinor: q.laborAmount,
    status: zeroArea ? "zero" : q.laborAmount === null ? "incomplete" : "complete",
    trace: [
      {
        op: "labor",
        detail: `labor = A (clean, without the tile reserve) × rate = ${frac(s.areaM2)} m² × rate`,
      },
    ],
  });

  return lines;
}

/**
 * Grout (TI-G, TZ §5.2). GEO: f = 1 − a·b/((a+w)(b+w)); jointL = A × f × d;
 * kg = jointL × yieldKgPerL. RATE: Q = A × rateKgPerM2. target = Q ×
 * (1 + p(reserve)); packs(target, packKg). The grout area is the total CLEAN
 * tiled area (tile reserve does not enlarge it).
 */
export function computeGroutKg(grout: GroutInput, groutAreaM2: Rat, tileAmm: Rat | null, tileBmm: Rat | null): Rat | null {
  if (isZero(groutAreaM2)) return null;
  if (grout.mode === "RATE") {
    return grout.rateKgPerM2 !== null && grout.rateKgPerM2.n >= 0n ? mul(groutAreaM2, grout.rateKgPerM2) : null;
  }
  // GEO needs the tile module and joint parameters.
  if (
    tileAmm === null ||
    tileBmm === null ||
    tileAmm.n <= 0n ||
    tileBmm.n <= 0n ||
    grout.groutWidthMm === null ||
    grout.groutWidthMm.n <= 0n ||
    grout.groutDepthMm === null ||
    grout.groutDepthMm.n <= 0n
  ) {
    return null;
  }
  const a = tileAmm;
  const b = tileBmm;
  // f = 1 − a·b/((a+w)(b+w)), exact rationals in mm.
  const fExact: Rat = sub(
    { n: 1n, d: 1n },
    div(mul(a, b), mul(add(a, grout.groutWidthMm), add(b, grout.groutWidthMm))),
  );
  // jointL (L) = A (m²) × f × d (mm): 1 m² × 1 mm = 1 L.
  const jointL = mul(mul(groutAreaM2, fExact), grout.groutDepthMm);
  // kg of product = jointL × yieldKgPerL; a 1:1 mix has yield 1 kg/L.
  return grout.yieldKgPerL !== null && grout.yieldKgPerL.n >= 0n ? mul(jointL, grout.yieldKgPerL) : null;
}

/**
 * Tile, floor and walls (TI, TZ §5.2). Never re-derives opening deductions —
 * areas come from GEO-03.
 */
export function calculateTile(input: TileInput): CalcResult {
  const errors: CalcError[] = [];
  const warnings: CalcError[] = [];
  const lines: EstimateLine[] = [];

  const floorQ = computeSurface(input.floor);
  const wallsQ = computeSurface(input.walls);
  errors.push(...floorQ.errors, ...wallsQ.errors);
  warnings.push(...floorQ.warnings, ...wallsQ.warnings);

  lines.push(...surfaceLines("ti.floor", "line.tile.floorBoxes", "line.tile.floorGlue", "line.tile.floorLabor", input.floor, floorQ));
  lines.push(...surfaceLines("ti.walls", "line.tile.wallBoxes", "line.tile.wallGlue", "line.tile.wallLabor", input.walls, wallsQ));

  // Grout area: the total clean tiled area of the enabled surfaces.
  const groutEnabled = input.grout.enabled;
  const groutArea = groutEnabled
    ? add(
        input.floor.enabled ? input.floor.areaM2 : { n: 0n, d: 1n },
        input.walls.enabled ? input.walls.areaM2 : { n: 0n, d: 1n },
      )
    : null;

  if (groutEnabled && groutArea) {
    // Tile module: prefer the floor dims, else the walls dims.
    const tileAmm = input.floor.enabled && input.floor.tileAmm !== null ? input.floor.tileAmm : input.walls.tileAmm;
    const tileBmm = input.floor.enabled && input.floor.tileBmm !== null ? input.floor.tileBmm : input.walls.tileBmm;

    if (input.grout.groutWidthMm !== null && input.grout.groutWidthMm.n <= 0n && input.grout.mode === "GEO") {
      errors.push({ code: "GROUT_WIDTH_INVALID", message: "joint width must be positive in the geometric mode (N-03)" });
    }
    if (
      input.grout.mode === "GEO" &&
      input.grout.groutDepthMm !== null &&
      input.grout.groutDepthMm.n <= 0n
    ) {
      errors.push({ code: "GROUT_DEPTH_INVALID", message: "joint depth must be positive (N-03)" });
    }
    if (input.grout.packKg !== null && input.grout.packKg.n <= 0n) {
      errors.push({ code: "GROUT_PACK_INVALID", message: "grout pack size must be positive (N-03)" });
    }
    if (input.grout.packPriceMinor !== null && input.grout.packPriceMinor.n < 0n) {
      errors.push({ code: "PRICE_NEGATIVE", message: "grout price must not be negative" });
    }
    if (input.grout.mode === "RATE" && (input.grout.rateKgPerM2 === null || input.grout.rateKgPerM2.n < 0n)) {
      errors.push({ code: "GROUT_RATE_MISSING", message: "manufacturer grout rate is required in the rate mode (N-04)" });
    }
    checkPct(input.grout.reservePct, "grout reserve percent", errors);

    const kg = computeGroutKg(input.grout, groutArea, tileAmm, tileBmm);
    const missingParams =
      kg === null &&
      !isZero(groutArea) &&
      (input.grout.mode === "RATE"
        ? input.grout.rateKgPerM2 === null || input.grout.rateKgPerM2.n < 0n
        : tileAmm === null ||
          tileBmm === null ||
          tileAmm.n <= 0n ||
          tileBmm.n <= 0n ||
          input.grout.groutWidthMm === null ||
          input.grout.groutWidthMm.n <= 0n ||
          input.grout.groutDepthMm === null ||
          input.grout.groutDepthMm.n <= 0n);
    if (missingParams) {
      errors.push({
        code: "GROUT_PARAMS_MISSING",
        message: "grout parameters are incomplete — explicit incompleteness, no universal density (N-04)",
      });
    }
    if (kg !== null && input.grout.yieldKgPerL === null && input.grout.mode === "GEO") {
      errors.push({ code: "GROUT_YIELD_MISSING", message: "grout yield kg/L is required for kg packaging (N-04)" });
    }

    const packOk = input.grout.packKg !== null && input.grout.packKg.n > 0n;
    const target = kg !== null ? mul(kg, add(fromInt(1n), div(input.grout.reservePct, fromInt(100n)))) : null;
    const packs: bigint | null = target !== null && packOk ? packsOf(target, input.grout.packKg!) : null;
    if (target !== null && !packOk) {
      errors.push({ code: "GROUT_PACK_MISSING", message: "grout pack size is required for a positive target (N-04)" });
    }
    if (target !== null && packs === 0n) {
      warnings.push({
        code: "EFFECTIVE_PURCHASE_ZERO",
        message: "effective purchase is 0 with a positive requirement (N-04)",
      });
    }
    const amount: MinorUnit | null =
      packs !== null && input.grout.packPriceMinor !== null && input.grout.packPriceMinor.n >= 0n
        ? roundMinor(mul(fromInt(packs), input.grout.packPriceMinor))
        : null;

    lines.push({
      slotKey: "ti.grout",
      groupId: "MATERIALS",
      labelKey: "line.tile.grout",
      qtyExact: target,
      unit: "kg",
      packs,
      unitPriceExact:
        input.grout.packPriceMinor !== null && input.grout.packPriceMinor.n >= 0n
          ? toExactQty(input.grout.packPriceMinor)
          : null,
      amountMinor: amount,
      status: isZero(groutArea) ? "zero" : amount === null ? "incomplete" : "complete",
      trace: kg
        ? [
            {
              op: "groutKg",
              detail:
                input.grout.mode === "GEO"
                  ? `groutKg = A × (1 − a·b/((a+w)(b+w))) × d × yield = ${frac(kg)} kg`
                  : `groutKg = A × rate = ${frac(kg)} kg`,
              exactValue: frac(kg),
            },
            ...(target
              ? [{ op: "groutTarget", detail: `target = groutKg × (1 + p(reserve)) = ${frac(target)} kg`, exactValue: frac(target) }]
              : []),
            ...(packs !== null
              ? [{ op: "groutPacks", detail: `groutPacks = packs(target, packKg) = ${packs}`, roundedTo: `${packs} packs` }]
              : []),
          ]
        : [],
    });
  }

  // Extras: holes, corners, complex cuts — separate lines; zero → no line.
  const extras: ReadonlyArray<{ key: "holes" | "corners" | "cuts"; slot: string; label: string }> = [
    { key: "holes", slot: "ti.holes", label: "line.tile.holes" },
    { key: "corners", slot: "ti.corners", label: "line.tile.corners" },
    { key: "cuts", slot: "ti.cuts", label: "line.tile.cuts" },
  ];
  for (const e of extras) {
    const rate = input.extras[e.key];
    if (rate.count < 0 || !Number.isInteger(rate.count)) {
      errors.push({ code: "COUNT_INVALID", message: `${e.key} count must be a non-negative integer (N-03)` });
      continue;
    }
    if (rate.count === 0) continue; // a zero count produces no line (TZ §5.2)
    if (rate.rateMinor !== null && rate.rateMinor.n < 0n) {
      errors.push({ code: "PRICE_NEGATIVE", message: `${e.key} rate must not be negative` });
    }
    const amount: MinorUnit | null =
      rate.rateMinor !== null && rate.rateMinor.n >= 0n ? roundMinor(mul(fromInt(BigInt(rate.count)), rate.rateMinor)) : null;
    lines.push({
      slotKey: e.slot,
      groupId: "LABOR",
      labelKey: e.label,
      qtyExact: fromInt(BigInt(rate.count)),
      unit: "pcs",
      packs: null,
      unitPriceExact: rate.rateMinor !== null && rate.rateMinor.n >= 0n ? toExactQty(rate.rateMinor) : null,
      amountMinor: amount,
      status: amount === null ? "incomplete" : "complete",
      trace: [{ op: e.key, detail: `${e.key} = count × rate = ${rate.count} pcs` }],
    });
  }

  return { lines, errors, warnings };
}
