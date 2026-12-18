/**
 * Document quote totals — the adapted QuickQuote quote-calc core (TZ §13.2,
 * DEC-07; donor src/lib/quote-calc.ts, customer-owned code). This is the
 * computeTotals basis: it composes the stage-1 money and tax primitives
 * (money.ts, tax.ts) into one document-level calculation over estimate
 * lines, and never re-implements rounding or allocation on its own.
 *
 * Adaptations from the donor (all recorded in docs/FORMULA_PROVENANCE.md):
 * - Quantities are exact rationals (§3), not numbers with 3 decimals; money
 *   is bigint minor units of the document currency — no currency is baked in.
 * - Equal remainder ties sort by stable lineId (ASCII ascending), not by
 *   array index (TZ §6) — the donor sorted by index.
 * - Uplift NONE/MARKUP/MARGIN added (§6.1 p. 2); lines outside the uplift
 *   base (delivery, lifting, other) are marked by the caller.
 * - Positional (line) discounts are supported with the §6.2 R2 discount base
 *   (Σ lineAfterDisc); in the MVP they are always 0, so the base equals
 *   Σ bill[i] per §6.1 — both readings of §13.2 coincide.
 * - No MAX_STORED_CENTS / totalsStorageError: bigint minor units have no
 *   32-bit storage limit.
 * - An active tax mode without a rate yields an incomplete (null) tax total,
 *   never 0 (§6.2) — the donor required a numeric document rate.
 *
 * Sections never contribute money but keep their slot in the line totals.
 */

import { type Rat, add, cmp, div, fromInt, mul, sub } from "./rational";
import {
  allocateLargestRemainder,
  applyDocumentDiscount,
  applyUplift,
  roundMinor,
  sumMinor,
  type DiscountMode,
  type MinorUnit,
  type UpliftMode,
} from "./money";
import type { TaxMode } from "./tax";

export interface QuoteLine {
  /** Stable line id; remainder ties sort ASCII ascending by it (TZ §6). */
  readonly lineId: string;
  /** Exact quantity (§3); sections carry 0. */
  readonly qtyExact: Rat;
  /** Unit price in minor units of the document currency. */
  readonly unitPriceMinor: MinorUnit;
  /** Line rate override; null inherits the document rate. Ignored when mode NONE. */
  readonly taxRatePct: Rat | null;
  /** Positional discount, field value 0..100 (§6.2 R2); MVP callers pass 0. */
  readonly lineDiscountPct: Rat;
  /** Sections never contribute money (donor isSection). */
  readonly isSection: boolean;
  /** False for delivery/lifting/other — outside the uplift base (§6.1 p. 2). */
  readonly inUpliftBase: boolean;
}

export interface QuoteDocumentInput {
  readonly lines: readonly QuoteLine[];
  readonly uplift: { readonly mode: UpliftMode; readonly percent: Rat };
  readonly discount: { readonly mode: DiscountMode; readonly value: Rat };
  readonly taxMode: TaxMode;
  /** Document-level rate; lines with null inherit it. Null = not set (§6.2). */
  readonly taxRatePct: Rat | null;
}

export interface QuoteLineTotals {
  readonly lineId: string;
  /** Minor units; positional discount and uplift already applied; sections are 0. */
  readonly lineTotal: MinorUnit;
  /** Effective rate used for this line; null when no tax applies. */
  readonly taxRatePct: Rat | null;
  readonly taxAmount: MinorUnit;
}

export interface QuoteRateGroup {
  readonly ratePct: Rat;
  readonly base: MinorUnit;
  readonly tax: MinorUnit;
}

export interface QuoteDocumentTotals {
  readonly lines: readonly QuoteLineTotals[];
  /** Σ bill[i] — gross plus uplift, before discounts (donor subtotal semantics). */
  readonly subtotal: MinorUnit;
  /** Positional discounts + document discount (donor discountTotal semantics). */
  readonly discountTotal: MinorUnit;
  /** True when a fixed discount was clamped to the base (§6 warning). */
  readonly discountClamped: boolean;
  /** Null when the mode is active but a rate is missing (incomplete, §6.2). */
  readonly taxTotal: MinorUnit | null;
  /** docNet + tax for EXCLUSIVE; docNet otherwise; null while incomplete. */
  readonly total: MinorUnit | null;
  readonly taxBreakdown: readonly QuoteRateGroup[];
  readonly trace: readonly string[];
}

function maxZeroRat(r: Rat): Rat {
  return r.n < 0n ? fromInt(0n) : r;
}

function maxZeroMinor(v: MinorUnit): MinorUnit {
  return v < 0n ? 0n : v;
}

/**
 * Computes the document totals. Pure: no DB, no clock, no currency knowledge
 * beyond the minor units passed in — the same function serves live recalc
 * and the persisted snapshot path.
 */
export function computeQuoteTotals(input: QuoteDocumentInput): QuoteDocumentTotals {
  const trace: string[] = [];

  // 1. Gross per line: M(qty × price); sections never contribute money.
  //    Negative inputs are clamped to 0 exactly as the donor did — N-03
  //    refuses them at the input layer, this guard only pins the math.
  const gross = input.lines.map((line) =>
    line.isSection
      ? 0n
      : roundMinor(mul(maxZeroRat(line.qtyExact), fromInt(maxZeroMinor(line.unitPriceMinor)))),
  );

  // 2. Uplift (§6.1): MARKUP/MARGIN over participating lines only.
  const upliftEligible = input.lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => !line.isSection && line.inUpliftBase);
  const uplift = applyUplift(
    upliftEligible.map(({ line, index }) => ({
      id: line.lineId,
      weight: fromInt(gross[index] ?? 0n),
    })),
    input.uplift,
  );
  trace.push(uplift.trace);

  // 3. bill[i] = gross[i] + uplift[i] (§6.1).
  const bill = input.lines.map((line, index) => {
    if (line.isSection) return 0n;
    const share = line.inUpliftBase ? (uplift.perLine.get(line.lineId) ?? 0n) : 0n;
    return (gross[index] ?? 0n) + share;
  });
  const subtotal = sumMinor(bill);

  // 4. Positional discount (§6.2 R2): lineAfterDisc = M(bill × (1 − p)), never
  //    above the bill. MVP callers pass 0, so lineAfterDisc === bill.
  const lineAfterDisc = input.lines.map((line, index) => {
    if (line.isSection) return 0n;
    const p = div(maxZeroRat(line.lineDiscountPct), fromInt(100n));
    const discounted = roundMinor(mul(fromInt(bill[index] ?? 0n), sub(fromInt(1n), p)));
    return discounted > (bill[index] ?? 0n) ? (bill[index] ?? 0n) : discounted;
  });
  const positionalDiscount = sumMinor(bill.map((b, i) => b - (lineAfterDisc[i] ?? 0n)));

  // 5. Document discount over the post-positional base (§6.2); with the MVP
  //    positional 0 this base is exactly Σ bill[i] (§6.1, §13.2).
  const discount = applyDocumentDiscount(
    input.lines.map((line, index) => ({ id: line.lineId, weight: fromInt(lineAfterDisc[index] ?? 0n) })),
    input.discount,
  );
  trace.push(discount.trace);

  // 6. Net per line after the document discount.
  const net = input.lines.map((line, index) =>
    line.isSection ? 0n : (lineAfterDisc[index] ?? 0n) - (discount.perLine.get(line.lineId) ?? 0n),
  );
  const docNet = sumMinor(net);

  // 7. Tax per rate group (§6.2): the donor's mixed-rate grouping on the
  //    post-discount bases, computed with the tax.ts formulas. An active
  //    mode with a missing inherited rate makes the total incomplete.
  const groups = new Map<string, { ratePct: Rat; base: MinorUnit; lineIds: string[] }>();
  let rateMissing = false;
  input.lines.forEach((line, index) => {
    if (line.isSection || input.taxMode === "NONE") return;
    const ratePct = line.taxRatePct ?? input.taxRatePct;
    if (ratePct === null) {
      rateMissing = true;
      return;
    }
    const key = `${ratePct.n}/${ratePct.d}`;
    const group = groups.get(key) ?? { ratePct, base: 0n, lineIds: [] };
    group.base += net[index] ?? 0n;
    group.lineIds.push(line.lineId);
    groups.set(key, group);
  });

  const lineTax = new Map<string, MinorUnit>();
  const taxBreakdown: QuoteRateGroup[] = [];
  const sorted = [...groups.values()].sort((a, b) => cmp(a.ratePct, b.ratePct));
  for (const group of sorted) {
    const rate = div(group.ratePct, fromInt(100n));
    const groupTax =
      input.taxMode === "INCLUSIVE"
        ? roundMinor(mul(fromInt(group.base), div(group.ratePct, add(fromInt(100n), group.ratePct))))
        : roundMinor(mul(fromInt(group.base), rate));
    const shares = allocateLargestRemainder(
      groupTax,
      group.lineIds.map((id) => {
        const line = input.lines.find((l) => l.lineId === id);
        const index = input.lines.indexOf(line!);
        return { id, weight: fromInt(net[index] ?? 0n) };
      }),
    );
    for (const [id, share] of shares) lineTax.set(id, share);
    taxBreakdown.push({ ratePct: group.ratePct, base: group.base, tax: groupTax });
  }
  const computedTax = sumMinor(taxBreakdown.map((g) => g.tax));
  const taxTotal = rateMissing ? null : computedTax;
  if (input.taxMode !== "NONE") {
    trace.push(
      rateMissing
        ? `tax ${input.taxMode}: rate missing — tax total is incomplete`
        : `tax ${input.taxMode}: ${taxBreakdown.map((g) => `M(${g.base} × ${g.ratePct.n}/${g.ratePct.d}/100) = ${g.tax}`).join(", ")}`,
    );
  }

  // 8. Total: docNet + tax only for EXCLUSIVE (§6.2); incomplete stays null.
  const total =
    taxTotal === null ? null : input.taxMode === "EXCLUSIVE" ? docNet + taxTotal : docNet;

  return {
    lines: input.lines.map((line, index) => ({
      lineId: line.lineId,
      lineTotal: line.isSection ? 0n : (net[index] ?? 0n),
      taxRatePct: line.isSection || input.taxMode === "NONE" ? null : (line.taxRatePct ?? input.taxRatePct),
      taxAmount: lineTax.get(line.lineId) ?? 0n,
    })),
    subtotal,
    discountTotal: positionalDiscount + discount.discountTotal,
    discountClamped: discount.clamped,
    taxTotal,
    total,
    taxBreakdown,
    trace,
  };
}
