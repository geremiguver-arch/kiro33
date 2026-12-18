/**
 * Tax engine (TZ §6.2, MVP). Document modes: NONE (default), EXCLUSIVE
 * (added on top) or INCLUSIVE (already included in the amounts). The rate is
 * set explicitly on the document; a missing rate (null) is distinct from an
 * explicit 0% — an active mode with no rate makes the tax total incomplete,
 * never zero.
 *
 * Tax is computed after discounts over groupBase = Σ(postDocDiscount lines).
 * EXCLUSIVE: M(groupBase × rate/100). INCLUSIVE: M(groupBase × rate/(100+rate)).
 * Per-line decomposition allocates by the post-discount line bases with the
 * same largest-remainder rules as every other monetary split (TZ §6).
 *
 * The engine never decides tax liability: the rate comes from the user
 * (confirmed or edited from the regional proposal) — never from language,
 * address or a silent default.
 */

import { type Rat, add, div, fromInt, mul } from "./rational";
import { allocateLargestRemainder, roundMinor, type MinorUnit, type WeightedLine } from "./money";

export type TaxMode = "NONE" | "EXCLUSIVE" | "INCLUSIVE";
export type TaxType = "SALES_TAX" | "VAT";

/** Document-level tax configuration carried by the project snapshot (F-14, DATA-02). */
export interface TaxSpec {
  readonly type: TaxType;
  readonly mode: TaxMode;
  /** Effective rate, field value 0..100 (N-01); null = no rate entered. */
  readonly ratePct: Rat | null;
}

export const TAX_NONE: TaxSpec = { type: "SALES_TAX", mode: "NONE", ratePct: null };

export interface TaxResult {
  readonly mode: TaxMode;
  /**
   * Tax total in minor units; null when the mode is active but no rate is
   * set (incomplete tax total, §6.2). NONE and an explicit 0% both yield 0.
   */
  readonly taxTotalMinor: MinorUnit | null;
  /** Tax per line id, summing exactly to taxTotalMinor (0 for NONE). */
  readonly perLine: Map<string, MinorUnit>;
  readonly trace: string;
}

/**
 * Computes the document tax over post-discount line bases (§6.2). The
 * weights are the discounted line amounts; the allocation sums exactly to
 * the tax total.
 */
export function applyTax(lines: readonly WeightedLine[], spec: TaxSpec): TaxResult {
  if (spec.mode === "NONE" || spec.ratePct === null) {
    const incomplete = spec.mode !== "NONE" && spec.ratePct === null;
    const zeros = new Map(lines.map((l) => [l.id, 0n as MinorUnit]));
    return {
      mode: spec.mode,
      taxTotalMinor: incomplete ? null : 0n,
      perLine: zeros,
      trace: incomplete
        ? `tax ${spec.mode}: rate missing — tax total is incomplete`
        : "tax NONE: no tax",
    };
  }

  const base = lines.reduce((acc, l) => add(acc, l.weight), fromInt(0n));
  if (base.n === 0n) {
    return {
      mode: spec.mode,
      taxTotalMinor: 0n,
      perLine: new Map(lines.map((l) => [l.id, 0n as MinorUnit])),
      trace: `tax ${spec.mode}: base 0 — tax is 0`,
    };
  }

  const rate = div(spec.ratePct, fromInt(100n));
  let tax: MinorUnit;
  let trace: string;
  if (spec.mode === "EXCLUSIVE") {
    tax = roundMinor(mul(base, rate));
    trace = `tax EXCLUSIVE: M(base × rate/100) with base=${base.n}/${base.d}, rate=${spec.ratePct.n}/${spec.ratePct.d}/100`;
  } else {
    tax = roundMinor(mul(base, div(spec.ratePct, add(fromInt(100n), spec.ratePct))));
    trace = `tax INCLUSIVE: M(base × rate/(100+rate)) with base=${base.n}/${base.d}, rate=${spec.ratePct.n}/${spec.ratePct.d}/100`;
  }

  const perLine = allocateLargestRemainder(
    tax,
    lines.map((l) => ({ id: l.id, weight: l.weight })),
  );
  return { mode: spec.mode, taxTotalMinor: tax, perLine, trace };
}
