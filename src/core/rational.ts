/**
 * Exact rational arithmetic on bigint, the substrate for units and money.
 *
 * TZ N-01: decimal values that are not representable as a finite decimal
 * string after conversion/computation are stored as ExactQty {num, den}
 * with reduced integer strings and den > 0. Binary float is never used for
 * money or dimension arithmetic (TZ §3, §6).
 */

/** Wire form per N-01: reduced integer strings, den > 0. */
export interface ExactQty {
  readonly num: string;
  readonly den: string;
}

export interface Rat {
  readonly n: bigint;
  readonly d: bigint;
}

export class QuantityError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.name = "QuantityError";
    this.code = code;
  }
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

function make(n: bigint, d: bigint): Rat {
  if (d === 0n) throw new QuantityError("DIVISION_BY_ZERO", "denominator is zero");
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  const g = gcd(n, d) || 1n;
  return { n: n / g, d: d / g };
}

export const ZERO: Rat = { n: 0n, d: 1n };
export const ONE: Rat = { n: 1n, d: 1n };

export function fromInt(value: bigint | number): Rat {
  const n = typeof value === "number" ? BigInt(Math.trunc(value)) : value;
  return make(n, 1n);
}

/** Parses a canonical decimal string ("0.09290304", "-3.5") into an exact rational. */
export function fromDecimalString(s: string): Rat {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) throw new QuantityError("NOT_CANONICAL_DECIMAL", `not a canonical decimal string: ${s}`);
  const sign = m[1] === "-" ? -1n : 1n;
  const intPart = m[2] ?? "0";
  const fracPart = m[3] ?? "";
  const num = BigInt(intPart + fracPart) * sign;
  const den = 10n ** BigInt(fracPart.length);
  return make(num, den);
}

export function toExactQty(r: Rat): ExactQty {
  return { num: r.n.toString(), den: r.d.toString() };
}

export function fromExactQty(q: ExactQty): Rat {
  return make(BigInt(q.num), BigInt(q.den));
}

export function mul(a: Rat, b: Rat): Rat {
  return make(a.n * b.n, a.d * b.d);
}

export function div(a: Rat, b: Rat): Rat {
  if (b.n === 0n) throw new QuantityError("DIVISION_BY_ZERO", "division by zero");
  return make(a.n * b.d, a.d * b.n);
}

export function add(a: Rat, b: Rat): Rat {
  return make(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function sub(a: Rat, b: Rat): Rat {
  return make(a.n * b.d - b.n * a.d, a.d * b.d);
}

/** -1, 0 or 1. */
export function cmp(a: Rat, b: Rat): number {
  const left = a.n * b.d;
  const right = b.n * a.d;
  return left < right ? -1 : left > right ? 1 : 0;
}

export function isZero(r: Rat): boolean {
  return r.n === 0n;
}

export function isNegative(r: Rat): boolean {
  return r.n < 0n;
}

export function isPositive(r: Rat): boolean {
  return r.n > 0n;
}

/** Ceil of a rational ≥ 0 (used for purchase packs, never for money). */
export function ceilQty(r: Rat): bigint {
  if (r.n < 0n) throw new QuantityError("NEGATIVE_NOT_ALLOWED", "ceil of a negative quantity");
  const q = r.n / r.d;
  return r.n % r.d === 0n ? q : q + 1n;
}

/** Exact half-up rounding of a rational ≥ 0 to an integer. */
export function roundHalfUpBigInt(r: Rat): bigint {
  if (r.n < 0n) throw new QuantityError("NEGATIVE_NOT_ALLOWED", "half-up rounding of a negative value");
  return (2n * r.n + r.d) / (2n * r.d);
}

/**
 * Decimal expansion of a rational. Throws when the rational is not a
 * finite decimal — callers must fall back to the ExactQty {num, den} form
 * (N-01) instead of approximating.
 */
export function toDecimalString(r: Rat): string {
  const neg = r.n < 0n;
  const n = neg ? -r.n : r.n;
  let rem = n % r.d;
  let digits = "";
  const seen = new Map<bigint, number>();
  while (rem !== 0n && !seen.has(rem)) {
    seen.set(rem, digits.length);
    rem *= 10n;
    digits += (rem / r.d).toString();
    rem %= r.d;
  }
  if (rem !== 0n) {
    throw new QuantityError("REPEATING_DECIMAL", "value is not a finite decimal; use the ExactQty form");
  }
  const intPart = (n / r.d).toString();
  const body = digits === "" ? intPart : `${intPart}.${digits}`;
  return neg ? `-${body}` : body;
}

/** Approximate number for display only — never for decisions. */
export function toNumber(r: Rat): number {
  return Number(r.n) / Number(r.d);
}
