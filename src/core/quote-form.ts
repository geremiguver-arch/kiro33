/**
 * Form-level parsers for estimate line input — the adapted QuickQuote
 * quote-form.ts (TZ §13.2, DEC-07; donor src/lib/quote-form.ts,
 * customer-owned code). parseQuantity, parsePercent, isBlankRow, todayIso
 * and addDaysIso are ported; parseDollarsToMinorUnits is replaced by the
 * currency-neutral parseMoneyToMinor(input, formatLocale, currency) per
 * §13.2, applying N-01: no group separators, no exponents, precision by
 * the ISO-4217 minor digits of the currency. An empty field is NOT 0 (§3):
 * it returns null and the caller surfaces an issue — the donor treated an
 * empty price as 0, which the TZ forbids.
 *
 * Error codes reduce to the Issue.code style of the core (units.ts
 * InputErrorCode); buildPayload/QuoteApiPayload are not ported (§13.2).
 */

import { type Rat, fromDecimalString, fromInt, mul, roundHalfUpBigInt } from "./rational";
import { parseUserNumber, type InputErrorCode } from "./units";
import type { FormatLocale } from "../data/regions";

/** Decimal separator accepted for the format locale (N-01, I18N-01). */
export function decimalSeparator(formatLocale: FormatLocale): "." | "," {
  return formatLocale === "en-US" ? "." : ",";
}

/**
 * Normalizes user input to the canonical dot form before parseUserNumber:
 * the locale separator becomes a dot, everything else is N-01 territory.
 * Returns the cleaned string or an error code.
 */
function normalizeLocaleInput(raw: string, formatLocale: FormatLocale): { ok: true; value: string } | { ok: false; code: InputErrorCode } {
  const trimmed = raw.trim();
  if (trimmed === "") return { ok: false, code: "EMPTY" };
  const sep = decimalSeparator(formatLocale);
  // A comma in a dot locale is a group separator attempt; a dot in a comma
  // locale is the same in reverse — both are rejected (N-01).
  const foreign = sep === "." ? "," : ".";
  if (trimmed.includes(foreign)) return { ok: false, code: "GROUP_SEPARATOR" };
  return { ok: true, value: trimmed.replace(sep, ".") };
}

export type MoneyParseResult =
  | { readonly ok: true; readonly minor: bigint }
  | { readonly ok: false; readonly code: InputErrorCode };

/**
 * Currency-neutral money input (§13.2): parses the value in the format
 * locale and converts to minor units by the ISO-4217 digits of the
 * currency. Half-up on the exact rational; negative values are refused.
 */
export function parseMoneyToMinor(
  raw: string,
  formatLocale: FormatLocale,
  minorDigits: number,
): MoneyParseResult {
  const normalized = normalizeLocaleInput(raw, formatLocale);
  if (!normalized.ok) return { ok: false, code: normalized.code };
  const parsed = parseUserNumber(normalized.value, minorDigits);
  if (!parsed.ok) return { ok: false, code: parsed.error.code };
  if (parsed.value.n < 0n) return { ok: false, code: "FORBIDDEN_CHARS" };
  const scaled = mul(parsed.value, fromInt(10n ** BigInt(minorDigits)));
  return { ok: true, minor: roundHalfUpBigInt(scaled) };
}

export type QuantityParseResult =
  | { readonly ok: true; readonly value: Rat }
  | { readonly ok: false; readonly code: InputErrorCode };

/** Exact quantity input (§3): up to 3 decimals, locale separator, ≥ 0. */
export function parseQuantityExact(raw: string, formatLocale: FormatLocale): QuantityParseResult {
  const normalized = normalizeLocaleInput(raw, formatLocale);
  if (!normalized.ok) return { ok: false, code: normalized.code };
  const parsed = parseUserNumber(normalized.value, 3);
  if (!parsed.ok) return { ok: false, code: parsed.error.code };
  if (parsed.value.n < 0n) return { ok: false, code: "FORBIDDEN_CHARS" };
  return { ok: true, value: parsed.value };
}

export type PercentParseResult =
  | { readonly ok: true; readonly value: Rat }
  | { readonly ok: false; readonly code: InputErrorCode | "RANGE" };

/** Percent input 0..100 (N-01: 2 decimals max, locale separator; N-03 range). */
export function parsePercentExact(raw: string, formatLocale: FormatLocale): PercentParseResult {
  const normalized = normalizeLocaleInput(raw, formatLocale);
  if (!normalized.ok) return { ok: false, code: normalized.code };
  const parsed = parseUserNumber(normalized.value, 2);
  if (!parsed.ok) return { ok: false, code: parsed.error.code };
  if (parsed.value.n < 0n) return { ok: false, code: "FORBIDDEN_CHARS" };
  if (parsed.value.n > fromInt(100n).n * parsed.value.d) return { ok: false, code: "RANGE" };
  return { ok: true, value: parsed.value };
}

/**
 * A row blank in both name and price is skipped on save (donor isBlankRow
 * semantics, §6.4): an empty price is not 0 — it makes the row blank only
 * together with an empty name.
 */
export function isBlankRow(name: string, priceRaw: string): boolean {
  return name.trim() === "" && priceRaw.trim() === "";
}

/** Calendar date today, local time (donor todayIso, TZ §7.2 — no UTC shift). */
export function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/** Adds days to a calendar YYYY-MM-DD without UTC shifts (donor addDaysIso). */
export function addDaysIso(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00`);
  date.setDate(date.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Re-export for callers building rationals from minor units. */
export { fromDecimalString as ratFromDecimalString };
