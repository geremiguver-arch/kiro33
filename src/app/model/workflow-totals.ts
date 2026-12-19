/**
 * Project-level totals and money display: the reload-path recompute from
 * records, document totals over works, and the shared money/quantity
 * formatters.
 */

import type { EstimateLine, EstimateSummary } from "../../core/calc";
import { type ExactQty, fromExactQty, fromInt, mul, roundHalfUpBigInt } from "../../core/rational";
import { parseUserNumber } from "../../core/units";
import { TAX_NONE, type TaxSpec } from "../../core/tax";
import type { MinorUnit } from "../../core/money";
import type { ManualEditData, RoomRecord } from "../../data/db";
import { formatMoneyMinor } from "./format";
import { computeWorkEstimate, type PriceMap, type WorkEstimate } from "./workflow-estimate";
import { readAdjustments, readWorkParams, unitSystemOfRaw } from "./workflow-params";

export function workTotalMinor(summary: EstimateSummary): MinorUnit {
  return summary.totalMinor ?? summary.docNetMinor ?? summary.knownPartMinor;
}

/** Recomputes one work's estimate from records — the reload path (F-12).
 * The unit system rides on the stored params; tax defaults to NONE. */
export function estimateFromRecords(
  room: RoomRecord,
  workParamsRaw: Record<string, unknown>,
  manualEdits: readonly ManualEditData[],
  prices: PriceMap,
  tax: TaxSpec = TAX_NONE,
): WorkEstimate {
  return computeWorkEstimate(
    room,
    readWorkParams(workParamsRaw, unitSystemOfRaw(workParamsRaw)),
    manualEdits,
    prices,
    readAdjustments(workParamsRaw),
    tax,
  );
}

/** Sum of docNet (or known part) across works; used by list and project screens. */
export function projectTotalMinor(works: readonly { summary: EstimateSummary }[]): MinorUnit {
  return works.reduce((acc, w) => acc + workTotalMinor(w.summary), 0n);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** ExactQty unit price → half-up minor units (line display and PDF share it). */
export function minorFromExactQty(q: ExactQty): MinorUnit {
  return roundHalfUpBigInt(fromExactQty(q));
}

/** Integer minor units → "$1,234.56" (USD, en-US — the MVP default display). */
export function formatMinor(value: MinorUnit | null): string {
  return formatMoneyMinor(value, "USD", "en-US");
}

/**
 * Normalizes a user money input before the strict parse: a leading currency
 * symbol ($, €, £, ₴, ₽, zł…) is ignored, and a comma acts as the decimal
 * separator ("25,50" → "25.50"). Everything else is left for parseUserNumber
 * to reject — an invalid input stays a visible error, never a silent value.
 */
export function normalizeMoneyInput(raw: string): string {
  return raw
    .trim()
    .replace(/^[^\d.,-]+/, "")
    .replace(/,/g, ".");
}

/** Parses a user dollar amount ("12.5", "$12.50", "25,50") into integer minor units. */
export function parseMoneyMinor(raw: string): number | null {
  const cleaned = normalizeMoneyInput(raw);
  const parsed = parseUserNumber(cleaned, 2);
  if (!parsed.ok) return null;
  const cents = roundHalfUpBigInt(mul(parsed.value, fromInt(100n)));
  return cents >= 0n && cents <= Number.MAX_SAFE_INTEGER ? Number(cents) : null;
}

/** Quantity display for a line: exact quantity (2 decimals) with unit. */
export function qtyDisplay(line: EstimateLine): string {
  const number = qtyDisplayNoUnit(line);
  return line.unit ? `${number} ${line.unit}` : number;
}

/** Quantity without the unit suffix (PDF column layout uses its own unit column). */
export function qtyDisplayNoUnit(line: EstimateLine): string {
  if (line.qtyExact === null) return "—";
  const scaled = mul(line.qtyExact, fromInt(100n));
  const halfUp = roundHalfUpBigInt(scaled);
  const whole = halfUp / 100n;
  const frac = (halfUp % 100n).toString().padStart(2, "0");
  return `${whole}.${frac}`;
}
