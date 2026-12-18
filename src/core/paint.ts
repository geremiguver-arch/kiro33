/**
 * Paint calculator (PA, TZ §5.4) with the optional putty stage (SH §5.7).
 *
 * Contract (§5): a validated input produces exact quantities, purchase packs
 * packs(Q,U) = ceil(Q/U), estimate group lines, warnings/errors and trace
 * data for the "Why?" view. Wall deductions are never recomputed here — the
 * calculator consumes computeRoomGeometry output only (wallNetM2, ceilingM2);
 * walls and ceiling arrive as one summed area (GEO-03 output).
 *
 * Rate modes (TZ §5.4): a coat rate is either COVERAGE (surface area per
 * volume, litres = A × coats / coverage) or CONSUMPTION (volume per area,
 * litres = A × coats × rate). Only the selected mode applies — the two rate
 * kinds are never combined and a coat of the norm is never substituted by a
 * full cycle. The same algorithm computes the primer with its own inputs
 * (TZ §5.4), one coat by default.
 *
 * Reserve (TZ §5.4): default 0%; it applies to the purchase litres before
 * packs() and never enlarges the painted area or the labor pay.
 *
 * Coats/layers are integers 0..30; 0 means the coat is off — like a disabled
 * option it produces no line at all (extension of the TZ 1..30 range to make
 * a primer-only job expressible without a second switch).
 *
 * Putty (SH §5.7 shape): kg = A × layers × rateKgPerM2; the physical reserve
 * applies before the purchase only; bags = packs(target, bagKg). A datasheet
 * rate of a full layer is never multiplied by a layer thickness again.
 *
 * Money rules (§6): amounts are integer minor units, half-up rounded once
 * per line; N-04: an unknown price keeps the quantity, amount null, line
 * incomplete; a zero area yields a zero line, not a purchase.
 */

import {
  type Rat,
  add,
  div,
  fromInt,
  isZero,
  mul,
  toExactQty,
  toDecimalString,
  ZERO,
} from "./rational";
import type { CalcError, CalcResult, EstimateLine, TraceStep } from "./calc";
import { packsOf } from "./calc";
import { LIMITS, checkRange } from "./units";
import { type MinorUnit, roundMinor } from "./money";

export type PaintRateMode = "COVERAGE" | "CONSUMPTION";

/** coats must stay within the N-03 discrete band (TZ §5.4: 1..30, 0 = off). */
export const PAINT_COATS_MAX = 30;

export interface PaintCoatInput {
  readonly enabled: boolean;
  /** Applicable area in m² (wallNetM2 + ceilingM2 from GEO-03). */
  readonly areaM2: Rat;
  /** Integer 0..30; 0 = this coat is off (no lines). */
  readonly coats: number;
  readonly rateMode: PaintRateMode;
  /** COVERAGE mode: surface per volume, m²/L per coat; null = not entered. */
  readonly coverageM2PerL: Rat | null;
  /** CONSUMPTION mode: volume per surface, L/m² per coat; null = not entered. */
  readonly lPerM2: Rat | null;
  /** Package size in L; null = not entered (N-04). */
  readonly packL: Rat | null;
  /** Price per package in exact minor units; null = unknown price (N-04). */
  readonly packPriceMinor: Rat | null;
  /** Field value 0..100; default 0 (TZ §5.4). */
  readonly reservePct: Rat;
  /** Labor rate per m² per full cycle; null = not priced. */
  readonly laborRatePerM2Minor: Rat | null;
}

export interface PuttyInput {
  readonly enabled: boolean;
  /** Applicable area in m² (the same GEO-03 surfaces as the paint). */
  readonly areaM2: Rat;
  /** Integer 0..30; 0 = the stage is off (no lines). */
  readonly layers: number;
  /** Consumption kg/m² per layer; null = not entered (N-04). */
  readonly rateKgPerM2: Rat | null;
  readonly bagKg: Rat | null;
  /** Price per bag in exact minor units; null = unknown price (N-04). */
  readonly bagPriceMinor: Rat | null;
  /** Field value 0..100; default 0 (TZ §5.7). */
  readonly reservePct: Rat;
  /** Labor rate per m² for the puttying stage; null = not priced. */
  readonly laborRatePerM2Minor: Rat | null;
}

export interface PaintInput {
  readonly primer: PaintCoatInput;
  readonly paint: PaintCoatInput;
  readonly putty: PuttyInput;
}

/** Trace-safe rendering: an exact fraction — repeating decimals are fine. */
function frac(r: Rat): string {
  return `${r.n}/${r.d}`;
}

function checkPct(value: Rat, label: string, errors: CalcError[]): void {
  const range = checkRange(value, fromInt(BigInt(LIMITS.RESERVE_PCT_MAX)), true, label);
  if (!range.ok) errors.push({ code: "RESERVE_OUT_OF_RANGE", message: range.message });
}

function checkCoats(count: number, label: string, errors: CalcError[]): void {
  if (count < 0 || count > PAINT_COATS_MAX || !Number.isInteger(count)) {
    errors.push({ code: "LAYER_COUNT_OUT_OF_RANGE", message: `${label} must be an integer 0..${PAINT_COATS_MAX}` });
  }
}

/** litres of a coat before the reserve, or null when a required rate is missing. */
function coatLitres(c: PaintCoatInput, areaM2: Rat, errors: CalcError[]): Rat | null {
  const coats = Math.max(0, Math.min(PAINT_COATS_MAX, c.coats));
  if (c.rateMode === "COVERAGE") {
    if (c.coverageM2PerL === null || c.coverageM2PerL.n < 0n) {
      errors.push({
        code: "PAINT_RATE_MISSING",
        message: "coverage (m² per litre) is required in the coverage mode (N-04)",
      });
      return null;
    }
    if (isZero(c.coverageM2PerL)) {
      // PA-T02: a zero coverage coefficient is forbidden at A > 0.
      errors.push({
        code: "PAINT_RATE_ZERO",
        message: "coverage must be positive at a positive area (TZ §5.4, PA-T02)",
      });
      return null;
    }
    return div(mul(areaM2, fromInt(BigInt(coats))), c.coverageM2PerL);
  }
  if (c.lPerM2 === null || c.lPerM2.n < 0n) {
    errors.push({
      code: "PAINT_RATE_MISSING",
      message: "consumption (L per m²) is required in the consumption mode (N-04)",
    });
    return null;
  }
  return mul(mul(areaM2, fromInt(BigInt(coats))), c.lPerM2);
}

/**
 * One coat (paint or primer, TZ §5.4): litres = A × coats / coverage or
 * A × coats × rate; target = litres × (1 + p(reserve)); packs(target, packL).
 * The labor pay is A × rate per finished cycle, never enlarged by the reserve.
 */
function coatQuantities(
  slot: "paint" | "primer",
  c: PaintCoatInput,
  errors: CalcError[],
): {
  litres: Rat | null;
  target: Rat | null;
  packs: bigint | null;
  amount: MinorUnit | null;
  laborAmount: MinorUnit | null;
} {
  if (c.packL !== null && c.packL.n <= 0n) {
    errors.push({ code: "PAINT_PACK_INVALID", message: `${slot} package size must be positive (N-03)` });
  }
  if (c.packPriceMinor !== null && c.packPriceMinor.n < 0n) {
    errors.push({ code: "PRICE_NEGATIVE", message: `${slot} price must not be negative` });
  }
  if (c.laborRatePerM2Minor !== null && c.laborRatePerM2Minor.n < 0n) {
    errors.push({ code: "RATE_NEGATIVE", message: `${slot} labor rate must not be negative` });
  }
  checkPct(c.reservePct, `${slot} reserve percent`, errors);

  // Only reachable with the coat enabled (coatLines returns early otherwise).
  const zeroArea = isZero(c.areaM2);
  if (zeroArea) return { litres: ZERO, target: null, packs: 0n, amount: 0n, laborAmount: 0n };

  const litres = coatLitres(c, c.areaM2, errors);
  const packOk = c.packL !== null && c.packL.n > 0n;
  const target = litres !== null && !zeroArea ? mul(litres, add(fromInt(1n), div(c.reservePct, fromInt(100n)))) : null;
  const packs = target !== null && packOk ? packsOf(target, c.packL!) : null;
  if (target !== null && !packOk) {
    errors.push({ code: "PAINT_PACK_MISSING", message: `${slot} package size is required for a positive area (N-04)` });
  }
  const amount: MinorUnit | null =
    packs !== null && c.packPriceMinor !== null && c.packPriceMinor.n >= 0n
      ? roundMinor(mul(fromInt(packs), c.packPriceMinor))
      : null;
  const laborAmount: MinorUnit | null =
    c.laborRatePerM2Minor !== null && c.laborRatePerM2Minor.n >= 0n
      ? roundMinor(mul(c.areaM2, c.laborRatePerM2Minor))
      : null;
  return { litres, target, packs, amount, laborAmount };
}

/** Trace of one coat line: litres formula, reserve, packs. */
function coatTrace(c: PaintCoatInput, q: ReturnType<typeof coatQuantities>): TraceStep[] {
  if (q.litres === null || q.target === null) return [];
  const coats = Math.max(0, Math.min(PAINT_COATS_MAX, c.coats));
  const litresDetail =
    c.rateMode === "COVERAGE"
      ? `litres = A × coats / coverage = ${frac(c.areaM2)} × ${coats} / ${c.coverageM2PerL ? frac(c.coverageM2PerL) : "?"} = ${frac(q.litres)} L`
      : `litres = A × coats × rate = ${frac(c.areaM2)} × ${coats} × ${c.lPerM2 ? frac(c.lPerM2) : "?"} = ${frac(q.litres)} L`;
  return [
    { op: "litres", detail: litresDetail, exactValue: frac(q.litres) },
    { op: "target", detail: `target = litres × (1 + p(reserve)) = ${frac(q.target)} L`, exactValue: frac(q.target) },
    ...(q.packs !== null
      ? [{ op: "packs", detail: `packs = packs(target, packL) = ${q.packs}`, roundedTo: `${q.packs} packs` }]
      : []),
  ];
}

function coatLines(
  slot: "paint" | "primer",
  materialLabelKey: string,
  laborLabelKey: string,
  c: PaintCoatInput,
  errors: CalcError[],
): EstimateLine[] {
  const lines: EstimateLine[] = [];
  const off = !c.enabled || c.coats === 0;
  if (off) return lines;
  const zeroArea = isZero(c.areaM2);
  const q = coatQuantities(slot, c, errors);

  lines.push({
    slotKey: `pa.${slot}`,
    groupId: "MATERIALS",
    labelKey: materialLabelKey,
    qtyExact: q.target ?? q.litres ?? ZERO,
    unit: "L",
    packs: q.packs,
    unitPriceExact: c.packPriceMinor !== null && c.packPriceMinor.n >= 0n ? toExactQty(c.packPriceMinor) : null,
    amountMinor: q.amount,
    status: zeroArea ? "zero" : q.amount === null ? "incomplete" : "complete",
    trace: coatTrace(c, q),
  });

  // Labor line only when the cycle rate is entered (TZ §5.4): the PA-T03-US
  // reference totals without a priming rate — an unpriced operation produces
  // no line, not an incomplete one.
  if (c.laborRatePerM2Minor !== null && c.laborRatePerM2Minor.n >= 0n) {
    lines.push({
      slotKey: `pa.${slot === "paint" ? "painting" : "priming"}`,
      groupId: "LABOR",
      labelKey: laborLabelKey,
      qtyExact: c.areaM2,
      unit: "m2",
      packs: null,
      unitPriceExact: toExactQty(c.laborRatePerM2Minor),
      amountMinor: q.laborAmount,
      status: zeroArea ? "zero" : q.laborAmount === null ? "incomplete" : "complete",
      trace: [
        {
          op: "labor",
          detail: `labor = A (rate per finished cycle) = ${frac(c.areaM2)} m² × rate`,
        },
      ],
    });
  }

  return lines;
}

/**
 * Putty stage (SH §5.7): kg = A × layers × rateKgPerM2 (the datasheet rate of
 * a full layer is never multiplied by a thickness); target = kg × (1 + p(reserve));
 * bags = packs(target, bagKg); puttying labor = A × rate.
 */
function puttyLines(p: PuttyInput, errors: CalcError[]): EstimateLine[] {
  if (!p.enabled || p.layers === 0) return [];
  const lines: EstimateLine[] = [];

  if (p.rateKgPerM2 !== null && p.rateKgPerM2.n < 0n) {
    errors.push({ code: "RATE_NEGATIVE", message: "putty rate must not be negative" });
  }
  if (p.bagKg !== null && p.bagKg.n <= 0n) {
    errors.push({ code: "PUTTY_BAG_INVALID", message: "putty bag size must be positive (N-03)" });
  }
  if (p.bagPriceMinor !== null && p.bagPriceMinor.n < 0n) {
    errors.push({ code: "PRICE_NEGATIVE", message: "putty price must not be negative" });
  }
  if (p.laborRatePerM2Minor !== null && p.laborRatePerM2Minor.n < 0n) {
    errors.push({ code: "RATE_NEGATIVE", message: "putty labor rate must not be negative" });
  }
  checkPct(p.reservePct, "putty reserve percent", errors);
  checkCoats(p.layers, "putty layers", errors);

  const zeroArea2 = isZero(p.areaM2);
  if (zeroArea2) {
    const zeroLine = (slotKey: string, labelKey: string, group: EstimateLine["groupId"], unit: string): EstimateLine => ({
      slotKey,
      groupId: group,
      labelKey,
      qtyExact: ZERO,
      unit,
      packs: 0n,
      unitPriceExact: null,
      amountMinor: 0n,
      status: "zero",
      trace: [{ op: "area", detail: "A = 0: nothing to putty", exactValue: "0" }],
    });
    return [
      zeroLine("pa.putty", "line.paint.putty", "MATERIALS", "kg"),
      zeroLine("pa.puttying", "line.paint.puttying", "LABOR", "m2"),
    ];
  }

  const layers = Math.max(0, Math.min(PAINT_COATS_MAX, p.layers));
  let kg: Rat | null = null;
  if (p.rateKgPerM2 === null || p.rateKgPerM2.n < 0n) {
    errors.push({ code: "PUTTY_RATE_MISSING", message: "putty consumption is required for a positive area (N-04)" });
  } else {
    kg = mul(mul(p.areaM2, fromInt(BigInt(layers))), p.rateKgPerM2);
  }
  const bagOk = p.bagKg !== null && p.bagKg.n > 0n;
  const target = kg !== null ? mul(kg, add(fromInt(1n), div(p.reservePct, fromInt(100n)))) : null;
  const bags = target !== null && bagOk ? packsOf(target, p.bagKg!) : null;
  if (target !== null && !bagOk) {
    errors.push({ code: "PUTTY_BAG_MISSING", message: "putty bag size is required for a positive area (N-04)" });
  }
  const amount: MinorUnit | null =
    bags !== null && p.bagPriceMinor !== null && p.bagPriceMinor.n >= 0n
      ? roundMinor(mul(fromInt(bags), p.bagPriceMinor))
      : null;
  const laborAmount: MinorUnit | null =
    p.laborRatePerM2Minor !== null && p.laborRatePerM2Minor.n >= 0n
      ? roundMinor(mul(p.areaM2, p.laborRatePerM2Minor))
      : null;

  lines.push({
    slotKey: "pa.putty",
    groupId: "MATERIALS",
    labelKey: "line.paint.putty",
    qtyExact: target ?? kg ?? ZERO,
    unit: "kg",
    packs: bags,
    unitPriceExact: p.bagPriceMinor !== null && p.bagPriceMinor.n >= 0n ? toExactQty(p.bagPriceMinor) : null,
    amountMinor: amount,
    status: amount === null ? "incomplete" : "complete",
    trace: kg
      ? [
          { op: "puttyKg", detail: `puttyKg = A × layers × rate = ${frac(p.areaM2)} × ${layers} × ${p.rateKgPerM2 ? frac(p.rateKgPerM2) : "?"} = ${frac(kg)} kg`, exactValue: frac(kg) },
          ...(target ? [{ op: "target", detail: `target = puttyKg × (1 + p(reserve)) = ${toDecimalString(target)} kg`, exactValue: frac(target) }] : []),
          ...(bags !== null ? [{ op: "bags", detail: `bags = packs(target, bagKg) = ${bags}`, roundedTo: `${bags} bags` }] : []),
        ]
      : [],
  });

  // Puttying labor only when its rate is entered (same rule as the coats).
  if (p.laborRatePerM2Minor !== null && p.laborRatePerM2Minor.n >= 0n) {
    lines.push({
      slotKey: "pa.puttying",
      groupId: "LABOR",
      labelKey: "line.paint.puttying",
      qtyExact: p.areaM2,
      unit: "m2",
      packs: null,
      unitPriceExact: toExactQty(p.laborRatePerM2Minor),
      amountMinor: laborAmount,
      status: laborAmount === null ? "incomplete" : "complete",
      trace: [{ op: "labor", detail: `labor = A (puttying stage) = ${frac(p.areaM2)} m² × rate` }],
    });
  }

  return lines;
}

function validateArea(area: Rat, label: string, errors: CalcError[]): void {
  const range = checkRange(area, LIMITS.PHYSICAL_QTY_MAX, true, label);
  if (!range.ok) errors.push({ code: "AREA_OUT_OF_RANGE", message: range.message });
}

/**
 * Paint and priming over the GEO-03 surfaces (PA, TZ §5.4) with the optional
 * putty stage (SH §5.7). Never re-derives opening deductions — the area is
 * wallNetM2 + ceilingM2 of the enabled surfaces, computed by the caller.
 */
export function calculatePaint(input: PaintInput): CalcResult {
  const errors: CalcError[] = [];
  const warnings: CalcError[] = [];

  for (const [label, c] of [
    ["primer", input.primer],
    ["paint", input.paint],
  ] as const) {
    validateArea(c.areaM2, label, errors);
    checkCoats(c.coats, `${label} coats`, errors);
  }
  validateArea(input.putty.areaM2, "putty", errors);

  const lines: EstimateLine[] = [
    ...coatLines("primer", "line.paint.primer", "line.paint.priming", input.primer, errors),
    ...coatLines("paint", "line.paint.paint", "line.paint.painting", input.paint, errors),
    ...puttyLines(input.putty, errors),
  ];

  return { lines, errors, warnings };
}

/** Combined applicable area of the enabled surfaces (walls + ceiling). */
export function paintAreaM2(walls: Rat | null, ceiling: Rat | null): Rat {
  let area: Rat = ZERO;
  if (walls !== null) area = add(area, walls);
  if (ceiling !== null) area = add(area, ceiling);
  return area;
}
