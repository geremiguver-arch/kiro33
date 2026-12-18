/**
 * Calculation contract and the plaster (PL) calculator. TZ §5.1, §6, N-02,
 * N-03, N-04.
 *
 * Contract: a validated input produces exact quantities, purchase packs
 * packs(Q,U) = ceil(Q/U), estimate group lines, warnings/errors and trace
 * data for the "Why?" explanation. Geometry deductions are never repeated
 * here — the calculator consumes computeRoomGeometry output only.
 *
 * Money rules (§6): amounts are integer minor units, half-up rounded once
 * per line; intermediate areas, rates and quantities are never rounded.
 * N-04: null ≠ 0 — an unknown price keeps the quantity and yields a null
 * amount and an incomplete line; a zero area yields a zero line, not a
 * purchase.
 */

import {
  type ExactQty,
  type Rat,
  add,
  ceilQty,
  div,
  fromInt,
  isZero,
  mul,
  roundHalfUpBigInt,
  sub,
  toDecimalString,
  toExactQty,
  ZERO,
} from "./rational";
import { LIMITS, checkRange } from "./units";
import {
  type MinorUnit,
  applyDocumentDiscount,
  applyUplift,
  roundMinor,
  sumMinor,
} from "./money";
import { applyTax, TAX_NONE, type TaxMode, type TaxSpec, type TaxType } from "./tax";

export type EstimateGroupId = "MATERIALS" | "EQUIPMENT" | "LABOR" | "DELIVERY" | "LIFTING" | "OTHER";

export type LineStatus = "complete" | "incomplete" | "zero";

export interface TraceStep {
  /** Operation name, e.g. "mixMass", "packs", "uplift". */
  readonly op: string;
  /** Human-readable formula with substituted values for the "Why?" view. */
  readonly detail: string;
  /** Exact value behind the step, decimal or ExactQty {num, den}. */
  readonly exactValue?: string | undefined;
  /** Rounded result if a rounding was applied at this step. */
  readonly roundedTo?: string | undefined;
}

export interface EstimateLine {
  /** Stable slot key within the work (F-11). */
  readonly slotKey: string;
  readonly groupId: EstimateGroupId;
  readonly labelKey: string;
  /** Exact physical quantity (SI); null when the line carries no quantity. */
  readonly qtyExact: Rat | null;
  readonly unit: string;
  /** Discrete purchase packs/units after ceil; null when not applicable. */
  readonly packs: bigint | null;
  /** Unit price in exact minor units (integer cents → den "1"); null = unknown price (N-04). */
  readonly unitPriceExact: ExactQty | null;
  /** Line amount in minor units; null when the price is unknown. */
  readonly amountMinor: MinorUnit | null;
  readonly status: LineStatus;
  readonly trace: readonly TraceStep[];
}

export interface CalcError {
  readonly code: string;
  readonly message: string;
}

export interface CalcResult {
  readonly lines: readonly EstimateLine[];
  readonly errors: readonly CalcError[];
  readonly warnings: readonly CalcError[];
}

export interface PrimerOption {
  readonly enabled: boolean;
  /** Consumption L/m² per primer layer; null = not entered (N-04). */
  readonly rateLPerM2: Rat | null;
  /** Integer 1..30 (N-03). */
  readonly layers: number;
  /** Package size in L; null = not entered. */
  readonly packL: Rat | null;
  /** Price per package in exact minor units; null = unknown price (N-04). */
  readonly packPriceMinor: Rat | null;
}

export interface BeaconWall {
  /** Wall width in m. */
  readonly widthM: Rat;
  /** rawWall from GEO-03 (> 0 on a workable wall). */
  readonly rawWallM2: Rat;
  readonly panoramic: boolean;
}

export interface BeaconsOption {
  readonly enabled: boolean;
  /** Spacing between beacon lines, m. */
  readonly stepM: Rat | null;
  /** One beacon length, m. */
  readonly beaconLengthM: Rat | null;
  /** Field value 0..100; default 0 (TZ §5.1). */
  readonly reservePct: Rat;
  /** Price per piece; null = unknown price (N-04). */
  readonly pricePerPieceMinor: Rat | null;
  /** Per-wall geometry (GEO-03 walls). Absent → manualCount is required. */
  readonly walls?: readonly BeaconWall[];
  /** Room height m for perLine = ceil(H / beaconLength). */
  readonly heightM?: Rat | null;
  /** Manual piece count when only an area is known (TZ §5.1). */
  readonly manualCount?: number | null;
}

export interface MeshOption {
  readonly enabled: boolean;
  /** Field value 0..100; default 0 (TZ §5.1). */
  readonly reservePct: Rat;
  /** Sold by rolls (ceil to rolls) or by m² (no pack rounding, TZ §5.1). */
  readonly soldByRoll: boolean;
  /** Roll area m²; required when soldByRoll. */
  readonly rollM2: Rat | null;
  /** Price per roll (soldByRoll) or per m²; null = unknown price (N-04). */
  readonly priceMinor: Rat | null;
}

export interface FixedCostOption {
  readonly enabled: boolean;
  /** Fixed amount in exact minor units; null = unknown (N-04). */
  readonly amountMinor: Rat | null;
}

export interface LiftingOption {
  readonly enabled: boolean;
  /** Fixed total or per purchased mix bag (TZ §5.1). */
  readonly mode: "FIXED" | "PER_BAG";
  /** Fixed amount, mode FIXED. */
  readonly amountMinor: Rat | null;
  /** Price per bag, mode PER_BAG. */
  readonly pricePerBagMinor: Rat | null;
}

export interface PlasterInput {
  /** Wall net area in m² from computeRoomGeometry (never recomputed here). */
  readonly areaM2: Rat;
  readonly layerMm: Rat;
  /** Integer 1..30 (N-03). */
  readonly layerCount: number;
  readonly qKgPerM2PerMm: Rat | null;
  readonly bagKg: Rat | null;
  /** Bag price in exact minor units; null = unknown price (N-04). */
  readonly bagPriceMinor: Rat | null;
  /** Field value 0..100; default 10 per TZ §5.1. */
  readonly reservePct: Rat;
  /** Labor rate per m² in exact minor units; null = not priced. Imperial
   * rates convert to a non-integer cents-per-m² rational — exactness holds. */
  readonly laborRatePerM2Minor: Rat | null;
  /** Positive technological coefficient, default 1 (TZ §5.1). */
  readonly laborCoef: Rat;
  /** Options (§5.1): a disabled option needs no fields and creates no lines. */
  readonly primer?: PrimerOption;
  readonly beacons?: BeaconsOption;
  readonly mesh?: MeshOption;
  readonly delivery?: FixedCostOption;
  readonly lifting?: LiftingOption;
}

/** Validates the plaster numeric ranges (N-03). Returns errors for the hard ones. */
export function validatePlasterInput(input: PlasterInput): CalcError[] {
  const errors: CalcError[] = [];
  const areaRange = checkRange(input.areaM2, LIMITS.PHYSICAL_QTY_MAX, true, "area");
  if (!areaRange.ok) errors.push({ code: "AREA_OUT_OF_RANGE", message: areaRange.message });

  if (input.layerCount < 1 || input.layerCount > 30 || !Number.isInteger(input.layerCount)) {
    errors.push({ code: "LAYER_COUNT_OUT_OF_RANGE", message: "layer count must be an integer 1..30" });
  }
  const reserveRange = checkRange(input.reservePct, fromInt(BigInt(LIMITS.RESERVE_PCT_MAX)), true, "reserve percent");
  if (!reserveRange.ok) errors.push({ code: "RESERVE_OUT_OF_RANGE", message: reserveRange.message });

  if (input.bagPriceMinor !== null && input.bagPriceMinor.n < 0n) {
    errors.push({ code: "PRICE_NEGATIVE", message: "price must not be negative" });
  }
  if (input.bagPriceMinor !== null && cmpRatToLimit(input.bagPriceMinor, LIMITS.PRICE_MINOR_MAX) > 0) {
    errors.push({ code: "PRICE_OUT_OF_RANGE", message: "price exceeds 10^14 minor units (N-03)" });
  }
  if (input.laborRatePerM2Minor !== null && input.laborRatePerM2Minor.n < 0n) {
    errors.push({ code: "RATE_NEGATIVE", message: "labor rate must not be negative" });
  }
  if (input.laborCoef.n <= 0n) {
    errors.push({ code: "COEF_NOT_POSITIVE", message: "labor coefficient must be positive (TZ §5.1)" });
  }
  return errors;
}

/** packs(Q,U) = ceil(Q/U) for Q ≥ 0, U > 0; packs(0,U) = 0 (N-02). */
export function packsOf(qty: Rat, packSize: Rat): bigint {
  if (packSize.n <= 0n) throw new Error("pack size must be positive (N-03)");
  if (qty.n === 0n) return 0n;
  if (qty.n < 0n) throw new Error("quantity must be non-negative (N-03)");
  return ceilQty(div(qty, packSize));
}

/**
 * Options (§5.1): primer, beacons, mesh, delivery, lifting. Computed only
 * when enabled; a disabled option creates no lines and needs no fields.
 * Unknown price keeps the quantity and yields a null amount (N-04). A zero
 * area zeroes primer/beacons/mesh; explicitly chosen fixed delivery/lifting
 * costs remain (N-04). Labor and mix lines are untouched.
 */
function optionLines(
  input: PlasterInput,
  areaM2: Rat,
  zeroArea: boolean,
  bagsToBuy: bigint | null,
  errors: CalcError[],
  warnings: CalcError[],
): EstimateLine[] {
  const lines: EstimateLine[] = [];

  const priceOf = (
    packs: bigint | null,
    unitPrice: Rat | null,
  ): { unitPriceExact: ExactQty | null; amountMinor: MinorUnit | null } => ({
    unitPriceExact: unitPrice !== null && unitPrice.n >= 0n ? toExactQty(unitPrice) : null,
    amountMinor:
      packs !== null && unitPrice !== null && unitPrice.n >= 0n
        ? roundMinor(mul(fromInt(packs), unitPrice))
        : null,
  });

  // Primer: primerL = A × rate × layers; primerPacks = packs(primerL, packL).
  const primer = input.primer;
  if (primer?.enabled) {
    if (primer.rateLPerM2 !== null && primer.rateLPerM2.n < 0n) {
      errors.push({ code: "PRIMER_RATE_NEGATIVE", message: "primer rate must not be negative" });
    }
    if (primer.packL !== null && primer.packL.n <= 0n) {
      errors.push({ code: "PRIMER_PACK_INVALID", message: "primer pack size must be positive (N-03)" });
    }
    if (primer.packPriceMinor !== null && primer.packPriceMinor.n < 0n) {
      errors.push({ code: "PRICE_NEGATIVE", message: "primer price must not be negative" });
    }
    if (primer.layers < 1 || primer.layers > 30 || !Number.isInteger(primer.layers)) {
      errors.push({ code: "LAYER_COUNT_OUT_OF_RANGE", message: "primer layers must be an integer 1..30" });
    }
    if (zeroArea) {
      lines.push({
        slotKey: "pl.primer",
        groupId: "MATERIALS",
        labelKey: "line.plaster.primer",
        qtyExact: ZERO,
        unit: "L",
        packs: 0n,
        unitPriceExact: null,
        amountMinor: 0n,
        status: "zero",
        trace: [{ op: "primer", detail: "A = 0: no primer", exactValue: "0" }],
      });
    } else if (primer.rateLPerM2 === null || primer.rateLPerM2.n < 0n) {
      errors.push({ code: "PRIMER_RATE_MISSING", message: "primer rate is required when primer is enabled (N-04)" });
      lines.push({
        slotKey: "pl.primer",
        groupId: "MATERIALS",
        labelKey: "line.plaster.primer",
        qtyExact: null,
        unit: "L",
        packs: null,
        unitPriceExact: null,
        amountMinor: null,
        status: "incomplete",
        trace: [],
      });
    } else {
      const litres = mul(
        mul(areaM2, primer.rateLPerM2),
        fromInt(BigInt(Math.max(1, Math.min(30, primer.layers)))),
      );
      const packL = primer.packL;
      const packs: bigint | null = packL !== null && packL.n > 0n ? packsOf(litres, packL) : null;
      if (packs === null) {
        errors.push({ code: "PRIMER_PACK_MISSING", message: "primer pack size is required for a positive area (N-04)" });
      }
      const price = priceOf(packs, primer.packPriceMinor ?? null);
      lines.push({
        slotKey: "pl.primer",
        groupId: "MATERIALS",
        labelKey: "line.plaster.primer",
        qtyExact: litres,
        unit: "L",
        packs,
        ...price,
        status: price.amountMinor === null ? "incomplete" : "complete",
        trace: [
          {
            op: "primerL",
            detail: `primerL = A × rate × layers = ${toDecimalString(litres)} L`,
            exactValue: `${litres.n}/${litres.d}`,
          },
          ...(packs !== null
            ? [{ op: "primerPacks", detail: `primerPacks = packs(primerL, packL) = ${packs}`, roundedTo: `${packs} packs` }]
            : []),
        ],
      });
    }
  }

  // Beacons (TZ §5.1): per non-panoramic wall with rawWall > 0 —
  // lines[w] = ceil(width/step) + 1, perLine = ceil(H/beaconLength),
  // base = Σ lines[w]×perLine, beacons = ceil(base × (1 + p(reserve))).
  // A manual count overrides geometry (area-only input, TZ §5.1).
  const beacons = input.beacons;
  if (beacons?.enabled) {
    if (beacons.stepM !== null && beacons.stepM.n <= 0n) {
      errors.push({ code: "BEACON_STEP_INVALID", message: "beacon step must be positive (N-03)" });
    }
    if (beacons.beaconLengthM !== null && beacons.beaconLengthM.n <= 0n) {
      errors.push({ code: "BEACON_LENGTH_INVALID", message: "beacon length must be positive (N-03)" });
    }
    if (beacons.pricePerPieceMinor !== null && beacons.pricePerPieceMinor.n < 0n) {
      errors.push({ code: "PRICE_NEGATIVE", message: "beacon price must not be negative" });
    }
    const stepOk = beacons.stepM !== null && beacons.stepM.n > 0n;
    const lengthOk = beacons.beaconLengthM !== null && beacons.beaconLengthM.n > 0n;
    let base: bigint | null = null;
    if (beacons.manualCount != null && beacons.manualCount > 0) {
      base = BigInt(Math.trunc(beacons.manualCount));
    } else if (beacons.walls && beacons.heightM && stepOk && lengthOk) {
      base = beacons.walls.reduce((acc, w) => {
        if (w.panoramic || isZero(w.rawWallM2) || w.rawWallM2.n < 0n) return acc;
        const lineCount = ceilQty(div(w.widthM, beacons.stepM!)) + 1n;
        const perLine = ceilQty(div(beacons.heightM!, beacons.beaconLengthM!));
        return acc + lineCount * perLine;
      }, 0n);
    }
    if (base === null) {
      warnings.push({
        code: "BEACONS_NOT_COMPUTED",
        message: "beacons enabled but wall geometry or a manual count is missing (TZ §5.1)",
      });
    } else if (zeroArea || base === 0n) {
      lines.push({
        slotKey: "pl.beacons",
        groupId: "MATERIALS",
        labelKey: "line.plaster.beacons",
        qtyExact: ZERO,
        unit: "pcs",
        packs: 0n,
        unitPriceExact: null,
        amountMinor: 0n,
        status: "zero",
        trace: [{ op: "beacons", detail: "no workable walls: no beacons", exactValue: "0" }],
      });
    } else {
      const reserve = div(beacons.reservePct, fromInt(100n));
      const count = ceilQty(mul(fromInt(base), add(fromInt(1n), reserve)));
      const price = priceOf(count, beacons.pricePerPieceMinor ?? null);
      lines.push({
        slotKey: "pl.beacons",
        groupId: "MATERIALS",
        labelKey: "line.plaster.beacons",
        qtyExact: fromInt(count),
        unit: "pcs",
        packs: count,
        ...price,
        status: price.amountMinor === null ? "incomplete" : "complete",
        trace: [
          { op: "beaconBase", detail: `base = Σ(ceil(width/step)+1) × ceil(H/len) = ${base}`, exactValue: `${base}` },
          { op: "beacons", detail: `beacons = ceil(base × (1 + p(reserve))) = ${count}`, roundedTo: `${count} pcs` },
        ],
      });
    }
  }

  // Mesh: meshM2 = A × (1 + p(reserve)); packs only when sold by rolls.
  const mesh = input.mesh;
  if (mesh?.enabled) {
    if (mesh.priceMinor !== null && mesh.priceMinor.n < 0n) {
      errors.push({ code: "PRICE_NEGATIVE", message: "mesh price must not be negative" });
    }
    if (mesh.soldByRoll && mesh.rollM2 !== null && mesh.rollM2.n <= 0n) {
      errors.push({ code: "MESH_ROLL_INVALID", message: "mesh roll area must be positive (N-03)" });
    }
    if (zeroArea) {
      lines.push({
        slotKey: "pl.mesh",
        groupId: "MATERIALS",
        labelKey: "line.plaster.mesh",
        qtyExact: ZERO,
        unit: "m2",
        packs: 0n,
        unitPriceExact: null,
        amountMinor: 0n,
        status: "zero",
        trace: [{ op: "mesh", detail: "A = 0: no mesh", exactValue: "0" }],
      });
    } else {
      const reserve = div(mesh.reservePct, fromInt(100n));
      const meshM2 = mul(areaM2, add(fromInt(1n), reserve));
      const rollOk = !mesh.soldByRoll || (mesh.rollM2 !== null && mesh.rollM2.n > 0n);
      const packs: bigint | null = rollOk ? (mesh.soldByRoll ? packsOf(meshM2, mesh.rollM2!) : null) : null;
      if (!rollOk) {
        errors.push({ code: "MESH_ROLL_MISSING", message: "mesh roll area is required when sold by rolls (N-04)" });
      }
      const unitPrice = mesh.priceMinor ?? null;
      const amountMinor: MinorUnit | null =
        unitPrice !== null && unitPrice.n >= 0n && (!mesh.soldByRoll || packs !== null)
          ? roundMinor(mul(mesh.soldByRoll ? fromInt(packs!) : meshM2, unitPrice))
          : null;
      lines.push({
        slotKey: "pl.mesh",
        groupId: "MATERIALS",
        labelKey: "line.plaster.mesh",
        qtyExact: meshM2,
        unit: "m2",
        packs,
        unitPriceExact: unitPrice !== null ? toExactQty(unitPrice) : null,
        amountMinor,
        status: amountMinor === null ? "incomplete" : "complete",
        trace: [
          {
            op: "meshM2",
            detail: `meshM2 = A × (1 + p(reserve)) = ${toDecimalString(meshM2)} m²`,
            exactValue: `${meshM2.n}/${meshM2.d}`,
          },
          ...(packs !== null
            ? [{ op: "meshRolls", detail: `meshRolls = packs(meshM2, rollM2) = ${packs}`, roundedTo: `${packs} rolls` }]
            : []),
        ],
      });
    }
  }

  // Delivery: fixed; explicitly chosen fixed costs remain at A = 0 (N-04).
  const delivery = input.delivery;
  if (delivery?.enabled) {
    if (delivery.amountMinor !== null && delivery.amountMinor.n < 0n) {
      errors.push({ code: "COST_NEGATIVE", message: "delivery must not be negative" });
    }
    const amount: MinorUnit | null =
      delivery.amountMinor !== null && delivery.amountMinor.n >= 0n ? roundMinor(delivery.amountMinor) : null;
    lines.push({
      slotKey: "pl.delivery",
      groupId: "DELIVERY",
      labelKey: "line.plaster.delivery",
      qtyExact: null,
      unit: "",
      packs: null,
      unitPriceExact: null,
      amountMinor: amount,
      status: amount === null ? "incomplete" : amount === 0n ? "zero" : "complete",
      trace: [{ op: "delivery", detail: "fixed delivery cost" }],
    });
  }

  // Lifting: fixed total or per purchased mix bag (TZ §5.1).
  const lifting = input.lifting;
  if (lifting?.enabled) {
    if (lifting.mode === "PER_BAG") {
      if (lifting.pricePerBagMinor !== null && lifting.pricePerBagMinor.n < 0n) {
        errors.push({ code: "COST_NEGATIVE", message: "lifting must not be negative" });
      }
      const unitPrice = lifting.pricePerBagMinor ?? null;
      const amountMinor: MinorUnit | null =
        unitPrice !== null && bagsToBuy !== null && unitPrice.n >= 0n
          ? roundMinor(mul(fromInt(bagsToBuy), unitPrice))
          : null;
      lines.push({
        slotKey: "pl.lifting",
        groupId: "LIFTING",
        labelKey: "line.plaster.lifting",
        qtyExact: bagsToBuy !== null ? fromInt(bagsToBuy) : null,
        unit: "bag",
        packs: bagsToBuy,
        unitPriceExact: unitPrice !== null ? toExactQty(unitPrice) : null,
        amountMinor,
        status: amountMinor === null ? "incomplete" : "complete",
        trace: [{ op: "lifting", detail: `lifting = bagsToBuy × price (${bagsToBuy ?? "?"} bags)` }],
      });
    } else {
      if (lifting.amountMinor !== null && lifting.amountMinor.n < 0n) {
        errors.push({ code: "COST_NEGATIVE", message: "lifting must not be negative" });
      }
      const amount: MinorUnit | null =
        lifting.amountMinor !== null && lifting.amountMinor.n >= 0n ? roundMinor(lifting.amountMinor) : null;
      lines.push({
        slotKey: "pl.lifting",
        groupId: "LIFTING",
        labelKey: "line.plaster.lifting",
        qtyExact: null,
        unit: "",
        packs: null,
        unitPriceExact: null,
        amountMinor: amount,
        status: amount === null ? "incomplete" : amount === 0n ? "zero" : "complete",
        trace: [{ op: "lifting", detail: "fixed lifting cost" }],
      });
    }
  }

  return lines;
}

/**
 * Plaster of walls (PL, TZ §5.1), materials + labor.
 *
 * mixMass = A × layerMm × layerCount × q
 * bagsBase = packs(mixMass, bagKg)
 * mixTarget = mixMass × (1 + p(reservePct));  bagsToBuy = packs(mixTarget, bagKg)
 * labor = A × rate × coef (unrounded rate × coef, rounded once, §6)
 */
export function calculatePlaster(input: PlasterInput): CalcResult {
  const errors = validatePlasterInput(input);
  const warnings: CalcError[] = [];
  const lines: EstimateLine[] = [];

  // Zero area: quantities are 0, no purchase, unknown price is not an issue
  // (N-04); explicitly chosen fixed delivery/lifting costs remain.
  if (isZero(input.areaM2)) {
    const zeroMix: EstimateLine = {
        slotKey: "pl.mix.bags",
          groupId: "MATERIALS",
          labelKey: "line.plaster.mix",
          qtyExact: ZERO,
          unit: "bag",
          packs: 0n,
          unitPriceExact: input.bagPriceMinor ? toExactQty(input.bagPriceMinor) : null,
          amountMinor: 0n,
          status: "zero",
          trace: [{ op: "area", detail: "A = 0: no mix, no purchase", exactValue: "0" }],
    };
    return {
      lines: [zeroMix, ...optionLines(input, input.areaM2, true, 0n, errors, warnings)],
      errors,
      warnings,
    };
  }

  const layerCount = fromInt(BigInt(Math.max(1, Math.min(30, input.layerCount))));
  const coef = input.laborCoef;

  const mixMass: Rat | null = input.qKgPerM2PerMm
    ? mul(mul(input.areaM2, input.layerMm), mul(layerCount, input.qKgPerM2PerMm))
    : null;

  if (!input.qKgPerM2PerMm) {
    errors.push({ code: "RATE_MISSING", message: "mix consumption q is required for a positive area (N-04)" });
  }
  if (!input.bagKg) {
    errors.push({ code: "PACK_MISSING", message: "bag size is required for a positive area (N-04)" });
  }
  if (isZero(input.layerMm)) {
    warnings.push({
      code: "THICKNESS_ZERO",
      message: "layer thickness is 0 with plastering enabled (N-04)",
    });
  }
  // No datasheet limit field yet: warn above the 50 mm/layer hint threshold —
  // a hint threshold, not a norm (TZ §5.1).
  if (input.layerMm.n > 50n * input.layerMm.d) {
    warnings.push({
      code: "LAYER_THICKNESS_HIGH",
      message: "layer thickness exceeds the 50 mm hint threshold (TZ §5.1)",
    });
  }

  let bagsBase: bigint | null = null;
  let bagsToBuy: bigint | null = null;
  let mixTarget: Rat | null = null;

  if (mixMass && input.bagKg) {
    bagsBase = packsOf(mixMass, input.bagKg);
    const reserve = div(input.reservePct, fromInt(100n));
    mixTarget = mul(mixMass, add(fromInt(1n), reserve));
    bagsToBuy = packsOf(mixTarget, input.bagKg);
    if (bagsToBuy === 0n) {
      warnings.push({
        code: "EFFECTIVE_PURCHASE_ZERO",
        message: "effective purchase is 0 with a positive requirement (N-04)",
      });
    }
  }

  const materialTrace: TraceStep[] = [];
  if (mixMass) {
    materialTrace.push({
      op: "mixMass",
      detail: `mixMass = A × layerMm × layerCount × q = ${mixMass.n}/${mixMass.d} kg`,
      exactValue: `${mixMass.n}/${mixMass.d}`,
    });
  }
  if (bagsBase !== null && mixTarget && bagsToBuy !== null) {
    materialTrace.push({
      op: "bagsBase",
      detail: `bagsBase = ceil(mixMass / bagKg) = ${bagsBase}`,
      roundedTo: `${bagsBase} bags`,
    });
    materialTrace.push({
      op: "mixTarget",
      detail: `mixTarget = mixMass × (1 + p(reserve)) = ${mixTarget.n}/${mixTarget.d} kg`,
      exactValue: `${mixTarget.n}/${mixTarget.d}`,
    });
    materialTrace.push({
      op: "bagsToBuy",
      detail: `bagsToBuy = packs(mixTarget, bagKg) = ceil(${mixTarget.n}/${mixTarget.d} / bagKg) = ${bagsToBuy}`,
      roundedTo: `${bagsToBuy} bags`,
    });
  }

  // Amount = bagsToBuy × bagPrice, exact then rounded once (N-02, §6).
  const materialAmount: MinorUnit | null =
    bagsToBuy !== null && input.bagPriceMinor !== null
      ? roundMinor(mul(fromInt(bagsToBuy), input.bagPriceMinor))
      : null;

  lines.push({
    slotKey: "pl.mix.bags",
    groupId: "MATERIALS",
    labelKey: "line.plaster.mix",
    qtyExact: mixTarget ?? mixMass ?? ZERO,
    unit: "bag",
    packs: bagsToBuy,
    unitPriceExact: input.bagPriceMinor ? toExactQty(input.bagPriceMinor) : null,
    amountMinor: materialAmount,
    status: materialAmount === null ? "incomplete" : "complete",
    trace: materialTrace,
  });

  // Labor: qty = A; effective rate = rate × coef, rounded once (§6).
  const laborAmount: MinorUnit | null =
    input.laborRatePerM2Minor !== null
      ? roundMinor(mul(mul(input.areaM2, coef), input.laborRatePerM2Minor))
      : null;
  const laborExact: Rat | null =
    input.laborRatePerM2Minor !== null ? mul(mul(input.areaM2, coef), input.laborRatePerM2Minor) : null;
  const laborTrace: TraceStep[] = [
    {
      op: "labor",
      detail: `labor = A × coef × rate = M(${input.areaM2.n}/${input.areaM2.d} × ${coef.n}/${coef.d} × rate)`,
      exactValue: laborExact ? `${laborExact.n}/${laborExact.d}` : undefined,
      roundedTo: laborAmount !== null ? `${laborAmount} minor` : undefined,
    },
  ];

  lines.push({
    slotKey: "pl.labor",
    groupId: "LABOR",
    labelKey: "line.plaster.labor",
    qtyExact: input.areaM2,
    unit: "m2",
    packs: null,
    unitPriceExact: input.laborRatePerM2Minor ? toExactQty(input.laborRatePerM2Minor) : null,
    amountMinor: laborAmount,
    status: laborAmount === null ? "incomplete" : "complete",
    trace: laborTrace,
  });

  // Options (§5.1) join the estimate without touching the mix/labor lines.
  lines.push(...optionLines(input, input.areaM2, false, bagsToBuy, errors, warnings));

  return { lines, errors, warnings };
}

export type UpliftMode = "NONE" | "MARKUP" | "MARGIN";
export type DiscountMode = "NONE" | "FIXED" | "PERCENT";

export interface DocumentAdjustments {
  readonly uplift: { readonly mode: UpliftMode; readonly percent: Rat };
  readonly discount: { readonly mode: DiscountMode; readonly value: Rat };
  /** Project-level tax snapshot (§6.2); defaults to NONE when omitted. */
  readonly tax?: TaxSpec;
}

export interface EstimateGroupSummary {
  readonly groupId: EstimateGroupId;
  readonly totalMinor: MinorUnit;
  /** Number of unevaluated (unknown price) lines in the group. */
  readonly unpricedLines: number;
}

export interface EstimateSummary {
  readonly groups: readonly EstimateGroupSummary[];
  readonly subtotalMinor: MinorUnit;
  readonly upliftTotalMinor: MinorUnit;
  readonly discountTotalMinor: MinorUnit;
  /** docNet = Σ lines after discount (§6). */
  readonly docNetMinor: MinorUnit | null;
  /** "Known part" total when some lines have unknown prices (N-04). */
  readonly knownPartMinor: MinorUnit;
  readonly unevaluatedLines: number;
  /** Tax type of the document (§6.2); NONE is the default state. */
  readonly taxType: TaxType;
  /** Tax mode of the document (§6.2); NONE is the default state. */
  readonly taxMode: TaxMode;
  /** Tax total; null when the mode is active but no rate is set (incomplete). */
  readonly taxTotalMinor: MinorUnit | null;
  /** True for INCLUSIVE: the tax sits inside docNet, shown "incl." (§6.2). */
  readonly taxIncluded: boolean;
  /** Final document total: docNet + tax (EXCLUSIVE), docNet otherwise. */
  readonly totalMinor: MinorUnit | null;
  readonly trace: readonly string[];
}

/**
 * Document aggregation (§6): group sums, uplift on participating groups,
 * document discount, docNet. Delivery/lifting/other lines join the
 * document-discount base but not the uplift base (default §6 selection).
 */
export function summarizeEstimate(
  lines: readonly EstimateLine[],
  adjustments: DocumentAdjustments,
): EstimateSummary {
  const groupIds: EstimateGroupId[] = ["MATERIALS", "EQUIPMENT", "LABOR", "DELIVERY", "LIFTING", "OTHER"];
  const groups: EstimateGroupSummary[] = groupIds.map((groupId) => {
    const inGroup = lines.filter((l) => l.groupId === groupId && l.amountMinor !== null);
    const unpriced = lines.filter((l) => l.groupId === groupId && l.amountMinor === null && l.status !== "zero");
    return {
      groupId,
      totalMinor: sumMinor(inGroup.map((l) => l.amountMinor ?? 0n)),
      unpricedLines: unpriced.length,
    };
  });

  // Uplift base: materials + labor by default (§6); discount base: all priced lines.
  const upliftEligible = lines.filter(
    (l) => l.amountMinor !== null && (l.groupId === "MATERIALS" || l.groupId === "LABOR"),
  );
  const priced = lines.filter((l) => l.amountMinor !== null);

  const uplift = applyUplift(
    upliftEligible.map((l) => ({ id: l.slotKey, weight: { n: l.amountMinor ?? 0n, d: 1n } })),
    { mode: adjustments.uplift.mode, percent: adjustments.uplift.percent },
  );
  const discount = applyDocumentDiscount(
    priced.map((l) => ({ id: l.slotKey, weight: { n: l.amountMinor ?? 0n, d: 1n } })),
    { mode: adjustments.discount.mode, value: adjustments.discount.value },
  );

  const subtotal = sumMinor(priced.map((l) => l.amountMinor ?? 0n));
  const knownPart = subtotal;
  const docNet = subtotal + uplift.upliftTotal - discount.discountTotal;
  const unevaluated = lines.filter((l) => l.amountMinor === null && l.status !== "zero").length;

  // Tax (§6.2): computed after discounts, over the post-discount line bases.
  const taxSpec = adjustments.tax ?? TAX_NONE;
  const discountedWeights = priced.map((l) => ({
    id: l.slotKey,
    weight: {
      n: (l.amountMinor ?? 0n) - (discount.perLine.get(l.slotKey) ?? 0n),
      d: 1n,
    },
  }));
  const tax = applyTax(discountedWeights, taxSpec);
  // final = docNet + tax only for EXCLUSIVE; INCLUSIVE keeps docNet (§6.2).
  const taxIncomplete = tax.taxTotalMinor === null;
  const totalMinor: MinorUnit | null =
    unevaluated > 0 || taxIncomplete
      ? null
      : tax.mode === "EXCLUSIVE"
        ? docNet + (tax.taxTotalMinor ?? 0n)
        : docNet;

  return {
    groups,
    subtotalMinor: subtotal,
    upliftTotalMinor: uplift.upliftTotal,
    discountTotalMinor: discount.discountTotal,
    docNetMinor: unevaluated > 0 ? null : docNet,
    knownPartMinor: knownPart,
    unevaluatedLines: unevaluated,
    taxType: taxSpec.type,
    taxMode: tax.mode,
    taxTotalMinor: tax.taxTotalMinor,
    taxIncluded: tax.mode === "INCLUSIVE",
    totalMinor,
    trace: [uplift.trace, discount.trace, ...(discount.clamped ? ["fixed discount exceeded the base and was clamped"] : [])],
  };
}

/** Display helper: half-up rounding of an area to 2 decimals (N-02). */
export function areaDisplay2(area: Rat): string {
  const scaled = mul(area, fromInt(100n));
  const halfUp = roundHalfUpBigInt(scaled);
  const whole = halfUp / 100n;
  const frac = halfUp % 100n;
  return `${whole}.${frac.toString().padStart(2, "0")}`;
}

/** Convenience: subtract with a floor at zero for guarded nets. */
export function floorAtZero(a: Rat, b: Rat): Rat {
  const r = sub(a, b);
  return r.n < 0n ? ZERO : r;
}

/** Sign of a − limit: 1 above, 0 equal, −1 below (bigint limit). */
function cmpRatToLimit(a: Rat, limit: bigint): number {
  return a.n > limit * a.d ? 1 : a.n < limit * a.d ? -1 : 0;
}
