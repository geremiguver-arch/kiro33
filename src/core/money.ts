/**
 * Money: integer minor units on bigint, half-up rounding, markup / discount,
 * largest-remainder allocation (TZ §6). The document tax (§6.2) lives in
 * core/tax.ts and reuses the same allocation rules.
 *
 * No binary float ever touches a monetary value: every amount is an exact
 * rational until it is rounded once, half-up, onto an integer minor unit.
 *
 * Provenance (docs/FORMULA_PROVENANCE.md):
 * - roundHalfUpRational and the largest-remainder allocator are ported from
 *   QuickQuote src/lib/quote-calc.ts (roundHalfUp, allocateProportionally)
 *   and reworked for exact rational input and stable lineId tie-breaking
 *   per TZ §6. QuickQuote is customer-owned code (DEC-07): all rights
 *   confirmed by the customer on 18.12.2026 — the transfer is allowed per
 *   §13.2 without license restrictions.
 * - Markup/margin follow BuildVision src/markup.ts (MIT, © 2024 BuildVision),
 *   adapted from float to exact minor units per TZ §6.
 */

import {
  type ExactQty,
  type Rat,
  add,
  cmp,
  div,
  fromInt,
  mul,
  roundHalfUpBigInt,
  sub,
  toExactQty,
} from "./rational";

/** Integer minor currency units (cents for USD). */
export type MinorUnit = bigint;

export const MINOR_ZERO: MinorUnit = 0n;

/** M(x): exact half-up to the integer minor unit, x >= 0 (TZ §6). */
export function roundMinor(x: Rat): MinorUnit {
  return roundHalfUpBigInt(x);
}

/** Exact product of a quantity and a unit price, unrounded. */
export function qtyTimesPrice(qty: Rat, unitPriceMinor: MinorUnit): Rat {
  return mul(qty, fromInt(unitPriceMinor));
}

/** gross[i] = M(effectiveQty[i] × effectiveUnitPriceMinor[i]) (TZ §6). */
export function lineGrossMinor(qty: Rat, unitPriceMinor: MinorUnit): MinorUnit {
  return roundMinor(qtyTimesPrice(qty, unitPriceMinor));
}

export interface WeightedLine {
  /** Stable lineId; ties in the remainder sort ASCII-ascending by this id. */
  readonly id: string;
  /** Allocation weight, >= 0. */
  readonly weight: Rat;
}

/**
 * Splits a non-negative total of minor units across weighted lines with the
 * largest-remainder method so the parts always sum exactly to the total.
 * Zero-weight lines get zero; ties sort by lineId ASCII ascending (TZ §6).
 * With an all-zero weight set only total = 0 is allowed.
 */
export function allocateLargestRemainder(
  total: MinorUnit,
  lines: readonly WeightedLine[],
): Map<string, MinorUnit> {
  if (total < 0n) throw new Error("allocation total must be non-negative");

  const sumWeights = lines.reduce((acc, l) => add(acc, l.weight), fromInt(0n));
  if (sumWeights.n === 0n) {
    if (total === 0n) return new Map(lines.map((l) => [l.id, 0n]));
    throw new Error("all weights are zero; only total = 0 may be allocated");
  }

  const parts = new Map<string, MinorUnit>();
  const exact: Rat[] = [];
  const floors: MinorUnit[] = [];
  for (const line of lines) {
    const ideal = div(mul(line.weight, fromInt(total)), sumWeights);
    exact.push(ideal);
    const f = ideal.n / ideal.d;
    floors.push(f);
    parts.set(line.id, f);
  }
  const allocated = floors.reduce((a, b) => a + b, 0n);
  let remainder = total - allocated;

  const order = lines
    .map((line, i) => {
      const e = exact[i]!;
      const fl = floors[i]!;
      const fraction = sub(e, fromInt(fl));
      return { id: line.id, index: i, fractionNum: fraction.n, fractionDen: fraction.d };
    })
    .sort((a, b) => {
      // Descending fractional remainder, ties by lineId ASCII ascending.
      const left = a.fractionNum * b.fractionDen;
      const right = b.fractionNum * a.fractionDen;
      if (left !== right) return left > right ? -1 : 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

  for (const o of order) {
    if (remainder <= 0n) break;
    const idx = o.index;
    parts.set(lines[idx]!.id, (floors[idx] ?? 0n) + 1n);
    remainder -= 1n;
  }
  return parts;
}

export type UpliftMode = "NONE" | "MARKUP" | "MARGIN";

export interface UpliftInput {
  readonly mode: UpliftMode;
  /** Field value p(x)=x/100: 10 means 10% (N-01). MARKUP 0..1000, MARGIN 0..100 exclusive. */
  readonly percent: Rat;
}

export interface UpliftResult {
  readonly upliftTotal: MinorUnit;
  /** Uplift per line id, summing exactly to upliftTotal. */
  readonly perLine: Map<string, MinorUnit>;
  readonly trace: string;
}

/**
 * Document uplift (TZ §6): MARKUP → M(S×p); MARGIN → M(S/(1−p)) − S.
 * Allocated across participating lines proportionally to their gross.
 */
export function applyUplift(
  lines: readonly WeightedLine[],
  input: UpliftInput,
): UpliftResult {
  if (input.mode === "NONE") {
    return {
      upliftTotal: 0n,
      perLine: new Map(lines.map((l) => [l.id, 0n])),
      trace: "uplift NONE: no uplift",
    };
  }
  const p = div(input.percent, fromInt(100n));

  const sumWeights = lines.reduce((acc, l) => add(acc, l.weight), fromInt(0n));
  if (sumWeights.n === 0n) {
    return {
      upliftTotal: 0n,
      perLine: new Map(lines.map((l) => [l.id, 0n])),
      trace: "uplift base S = 0: uplift is 0",
    };
  }
  const s = sumWeights;

  let uplift: MinorUnit;
  let trace: string;
  if (input.mode === "MARKUP") {
    uplift = roundMinor(mul(s, p));
    trace = `uplift MARKUP: M(S × p) with S=${s} minor, p=${input.percent.n}/${input.percent.d}/100`;
  } else {
    const oneMinusP = sub(fromInt(1n), p);
    if (oneMinusP.n <= 0n) {
      throw new Error("margin must be < 100% (N-03)");
    }
    uplift = roundMinor(div(s, oneMinusP)) - roundMinor(s);
    trace = `uplift MARGIN: M(S / (1 − p)) − S with S=${s} minor, p=${input.percent.n}/${input.percent.d}/100`;
  }

  const perLine = allocateLargestRemainder(
    uplift,
    lines.map((l) => ({ id: l.id, weight: l.weight })),
  );
  return { upliftTotal: uplift, perLine, trace };
}

export type DiscountMode = "NONE" | "FIXED" | "PERCENT";

export interface DiscountInput {
  readonly mode: DiscountMode;
  /** PERCENT: field value 0..100; FIXED: non-negative minor units. */
  readonly value: Rat;
}

export interface DiscountResult {
  readonly discountTotal: MinorUnit;
  /** Discount per line id, summing exactly to discountTotal. */
  readonly perLine: Map<string, MinorUnit>;
  /** True when a fixed discount was clamped to the base (TZ §6). */
  readonly clamped: boolean;
  readonly trace: string;
}

/** Document discount (TZ §6): D = min(base, M(base×p)) or min(base, fixed). */
export function applyDocumentDiscount(
  lines: readonly WeightedLine[],
  input: DiscountInput,
): DiscountResult {
  if (input.mode === "NONE") {
    return {
      discountTotal: 0n,
      perLine: new Map(lines.map((l) => [l.id, 0n])),
      clamped: false,
      trace: "discount NONE: no discount",
    };
  }
  const base = lines.reduce((acc, l) => add(acc, l.weight), fromInt(0n));
  if (base.n === 0n) {
    return {
      discountTotal: 0n,
      perLine: new Map(lines.map((l) => [l.id, 0n])),
      clamped: false,
      trace: "discount base 0: no discount",
    };
  }
  const baseMinor = roundMinor(base);
  let d: MinorUnit;
  let clamped = false;
  let trace: string;
  if (input.mode === "PERCENT") {
    const p = div(input.value, fromInt(100n));
    d = roundMinor(mul(base, p));
    trace = `discount PERCENT: min(base, M(base × p)) with base=${baseMinor}, p=${input.value.n}/${input.value.d}/100`;
  } else {
    const fixed = roundMinor(input.value);
    clamped = fixed > baseMinor;
    d = clamped ? baseMinor : fixed;
    trace = `discount FIXED: min(base, fixed) with base=${baseMinor}, fixed=${fixed}${clamped ? " (clamped to base)" : ""}`;
  }
  const perLine = allocateLargestRemainder(
    d,
    lines.map((l) => ({ id: l.id, weight: l.weight })),
  );
  return { discountTotal: d, perLine, clamped, trace };
}

/** Exact wire form of a minor amount for persistence (TZ DATA-01). */
export function minorToExactQty(v: MinorUnit): ExactQty {
  return toExactQty(fromInt(v));
}

/** Sum of minor amounts. */
export function sumMinor(values: readonly MinorUnit[]): MinorUnit {
  return values.reduce((a, b) => a + b, 0n);
}

/** Compare two minor amounts: -1, 0, 1. */
export function cmpMinor(a: MinorUnit, b: MinorUnit): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Re-export for trace payload use. */
export { cmp as cmpRat };
