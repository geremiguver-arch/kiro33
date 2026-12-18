/**
 * Units: SI core, exact imperial input/output (TZ N-01, N-03).
 *
 * Computation happens in SI (m, m², m³, kg, L, W, s; discrete pieces are
 * integers). Imperial units are exact rational conversion factors, never
 * float approximations. US-only MVP: no British gallon, no tax engine.
 */

import {
  type ExactQty,
  type Rat,
  div,
  fromDecimalString,
  fromExactQty,
  fromInt,
  mul,
  toExactQty,
  toNumber,
} from "./rational";

/** Exact factors per TZ N-01. */
export const EXACT_FACTORS = {
  IN_M: "0.0254",
  FT_M: "0.3048",
  FT2_M2: "0.09290304",
  FT3_M3: "0.028316846592",
  LB_KG: "0.45359237",
  USGAL_L: "3.785411784",
} as const;

const RAT_FACTORS = {
  inToM: fromDecimalString(EXACT_FACTORS.IN_M),
  ftToM: fromDecimalString(EXACT_FACTORS.FT_M),
  ft2ToM2: fromDecimalString(EXACT_FACTORS.FT2_M2),
  ft3ToM3: fromDecimalString(EXACT_FACTORS.FT3_M3),
  lbToKg: fromDecimalString(EXACT_FACTORS.LB_KG),
  usGalToL: fromDecimalString(EXACT_FACTORS.USGAL_L),
} as const;

export type LengthUnit = "m" | "mm" | "ft" | "in";
export type AreaUnit = "m2" | "ft2";
export type VolumeUnit = "m3" | "ft3";
export type MassUnit = "kg" | "lb";
export type LiquidUnit = "L" | "usGal";

/** Input precision per N-01: dimensions/quantities/packaging 3, rates 6, percents 2. */
export const PRECISION_DIMENSIONS = 3;
export const PRECISION_RATES = 6;
export const PRECISION_PERCENT = 2;

/** Hard business ranges per N-03 (dimension in metres). */
export const LIMITS = {
  ROOM_DIM_M_MAX: fromInt(1000n),
  ROUTE_M_MAX: fromInt(100000n),
  PHYSICAL_QTY_MAX: fromInt(10n ** 9n),
  DISCRETE_MAX: 100000,
  RESERVE_PCT_MAX: 100,
  MARKUP_PCT_MAX: 1000,
  MARGIN_PCT_MAX: 100,
  DISCOUNT_PCT_MAX: 100,
  PRICE_MINOR_MAX: 10n ** 14n,
} as const;

export type InputErrorCode =
  | "EMPTY"
  | "NOT_A_NUMBER"
  | "FORBIDDEN_CHARS"
  | "MULTIPLE_SEPARATORS"
  | "GROUP_SEPARATOR"
  | "MISSING_LEADING_ZERO"
  | "EXCESS_PRECISION";

export type ValidationError = { readonly code: InputErrorCode; readonly message: string };
export type ParseResult =
  | { readonly ok: true; readonly value: Rat }
  | { readonly ok: false; readonly error: ValidationError };

/**
 * User numeric input per N-01: edge-trim only, one decimal separator (dot
 * for en-US; comma never accepted there), leading digit required, no
 * NaN/Infinity/+/exponents/group separators, precision capped by kind.
 */
export function parseUserNumber(raw: string, maxDecimals: number): ParseResult {
  const s = raw.trim();
  if (s === "") return err("EMPTY", "value is empty");
  if (/\s/.test(s)) return err("FORBIDDEN_CHARS", "spaces inside the value are not allowed");
  if (/[^0-9.-]/.test(s)) {
    if (/[,;]/.test(s)) return err("GROUP_SEPARATOR", "group separators are not accepted");
    if (/e/i.test(s)) return err("FORBIDDEN_CHARS", "exponent notation is not accepted");
    if (/[+-]/.test(s)) return err("FORBIDDEN_CHARS", "a sign other than a leading minus is not allowed");
    return err("NOT_A_NUMBER", "value is not a number");
  }
  if (/\./.test(s)) {
    const dots = s.match(/\./g)?.length ?? 0;
    if (dots > 1) return err("MULTIPLE_SEPARATORS", "more than one decimal separator");
  }
  if (s.startsWith(".")) return err("MISSING_LEADING_ZERO", "leading zero is required");
  const dec = /^-?(\d+)(?:\.(\d+))?$/.exec(s);
  if (!dec) return err("NOT_A_NUMBER", "value is not a number");
  const frac = dec[2] ?? "";
  if (frac.length > maxDecimals) {
    return err("EXCESS_PRECISION", `at most ${maxDecimals} decimal places are accepted here`);
  }
  return { ok: true, value: fromDecimalString(s) };
}

/**
 * Strict integer (count) input per the stage-2 review: the same strict path
 * as parseUserNumber but integer-only. "abc", "1e3", "2.5", "-5" and ""
 * are rejected with a machine-readable code (UI maps codes to i18n
 * messages); only whole numbers within [min, max] parse. No silent
 * Math.max/Math.trunc coercion — invalid input never becomes a value.
 */
export type CountErrorCode =
  | "EMPTY"
  | "NOT_A_NUMBER"
  | "NOT_AN_INTEGER"
  | "NEGATIVE"
  | "OUT_OF_RANGE";

export type CountError = { readonly code: CountErrorCode; readonly message: string };
export type CountParseResult =
  | { readonly ok: true; readonly value: number }
  | { readonly ok: false; readonly error: CountError };

export function parseCountInput(raw: string, min: number, max: number): CountParseResult {
  const s = raw.trim();
  if (s === "") return countErr("EMPTY", "value is empty");
  if (!/^\d+$/.test(s)) {
    if (/^-\d+$/.test(s)) return countErr("NEGATIVE", "negative counts are not accepted");
    if (/^\d+\.\d*$/.test(s) || /^-\d+\.\d*$/.test(s)) return countErr("NOT_AN_INTEGER", "a whole number is required");
    return countErr("NOT_A_NUMBER", "value is not a number");
  }
  const value = Number(s);
  if (!Number.isFinite(value) || value > max || value < min) {
    return countErr("OUT_OF_RANGE", `value must be between ${min} and ${max}`);
  }
  return { ok: true, value };
}

function countErr(code: CountErrorCode, message: string): CountParseResult {
  return { ok: false, error: { code, message } };
}

function err(code: InputErrorCode, message: string): ParseResult {
  return { ok: false, error: { code, message } };
}

/** N-03 range check: 0 < x <= max when allowZero is false, else 0 <= x <= max. */
export function checkRange(
  value: Rat,
  max: Rat,
  allowZero: boolean,
  label: string,
): { ok: true } | { ok: false; message: string } {
  const tooSmall = allowZero ? value.n < 0n : value.n <= 0n;
  if (tooSmall) {
    return { ok: false, message: `${label} must be ${allowZero ? ">= 0" : "> 0"}` };
  }
  if (value.n > max.n * value.d) {
    return { ok: false, message: `${label} exceeds the allowed range` };
  }
  return { ok: true };
}

export interface Converted {
  readonly si: Rat;
  readonly exact: ExactQty;
}

/** Exact conversion of a user-entered length to SI metres. */
export function lengthToM(value: Rat, unit: LengthUnit): Converted {
  switch (unit) {
    case "m":
      return wrap(value);
    case "mm":
      return wrap(div(value, fromInt(1000n)));
    case "ft":
      return wrap(mul(value, RAT_FACTORS.ftToM));
    case "in":
      return wrap(mul(value, RAT_FACTORS.inToM));
  }
}

/** Exact conversion of an area to SI m². */
export function areaToM2(value: Rat, unit: AreaUnit): Converted {
  return unit === "m2" ? wrap(value) : wrap(mul(value, RAT_FACTORS.ft2ToM2));
}

/** Exact conversion of a volume to SI m³. */
export function volumeToM3(value: Rat, unit: VolumeUnit): Converted {
  return unit === "m3" ? wrap(value) : wrap(mul(value, RAT_FACTORS.ft3ToM3));
}

/** Exact conversion of a mass to SI kg. */
export function massToKg(value: Rat, unit: MassUnit): Converted {
  return unit === "kg" ? wrap(value) : wrap(mul(value, RAT_FACTORS.lbToKg));
}

/** Exact conversion of a liquid volume to SI litres. */
export function liquidToL(value: Rat, unit: LiquidUnit): Converted {
  return unit === "L" ? wrap(value) : wrap(mul(value, RAT_FACTORS.usGalToL));
}

function wrap(si: Rat): Converted {
  return { si, exact: toExactQty(si) };
}

/** Compound rates convert numerator/denominator separately (N-01). */
export function ratePerAreaToKgPerM2(value: Rat, unit: MassUnit, perUnit: AreaUnit): Converted {
  const num = massToKg(value, unit).si;
  const den = areaToM2(fromInt(1n), perUnit).si;
  return wrap(div(num, den));
}

export { RAT_FACTORS };
export { toNumber as approx };
export { fromExactQty as exactToRat };
