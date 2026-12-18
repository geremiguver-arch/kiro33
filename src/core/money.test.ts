import { describe, expect, it } from "vitest";
import {
  allocateLargestRemainder,
  applyDocumentDiscount,
  applyUplift,
  lineGrossMinor,
  roundMinor,
} from "./money";
import { fromDecimalString, fromInt } from "./rational";

describe("half-up rounding (M(x), TZ §6)", () => {
  it("rounds .5 up and below .5 down, exactly", () => {
    expect(roundMinor(fromDecimalString("12.5"))).toBe(13n);
    expect(roundMinor(fromDecimalString("12.49"))).toBe(12n);
    expect(roundMinor(fromDecimalString("0.5"))).toBe(1n);
    expect(roundMinor(fromDecimalString("16666.5"))).toBe(16667n);
  });

  it("never sees binary float noise (rational input)", () => {
    // In float, 2.675 is 2.67499… and ×100 paths misround it; the exact
    // rational 2.675 rounds half-up to 3 minor units cleanly.
    expect(roundMinor(fromDecimalString("2.675"))).toBe(3n);
  });
});

describe("lineGrossMinor (§6 gross[i] = M(qty × price))", () => {
  it("rounds once, from the exact product", () => {
    // 0.5 × 333.33 cents → 16666.5 → 16667.
    expect(lineGrossMinor(fromDecimalString("0.5"), 33333n)).toBe(16667n);
    // Fractional quantity with a repeating exact product.
    expect(lineGrossMinor(fromDecimalString("1.5"), 33333n)).toBe(50000n); // 49999.5 → 50000
  });
});

describe("allocateLargestRemainder (TZ §6)", () => {
  it("parts always sum exactly to the total", () => {
    const parts = allocateLargestRemainder(100n, [
      { id: "a", weight: fromInt(1n) },
      { id: "b", weight: fromInt(1n) },
      { id: "c", weight: fromInt(1n) },
    ]);
    expect([...parts.values()].reduce((x, y) => x + y, 0n)).toBe(100n);
  });

  it("distributes the remainder to the largest fractional parts", () => {
    // 10 among weights 1,1,1 → ideal 3.33…; remainder 1 goes to the first lineId.
    const parts = allocateLargestRemainder(10n, [
      { id: "a", weight: fromInt(1n) },
      { id: "b", weight: fromInt(1n) },
      { id: "c", weight: fromInt(1n) },
    ]);
    expect(parts.get("a")).toBe(4n);
    expect(parts.get("b")).toBe(3n);
    expect(parts.get("c")).toBe(3n);
  });

  it("ties sort by lineId ASCII ascending, not array position", () => {
    const parts = allocateLargestRemainder(1n, [
      { id: "zeta", weight: fromInt(1n) },
      { id: "alpha", weight: fromInt(1n) },
    ]);
    expect(parts.get("alpha")).toBe(1n);
    expect(parts.get("zeta")).toBe(0n);
  });

  it("zero-weight lines get nothing; all-zero weights only allow total 0", () => {
    const parts = allocateLargestRemainder(5n, [
      { id: "a", weight: fromInt(0n) },
      { id: "b", weight: fromInt(2n) },
    ]);
    expect(parts.get("a")).toBe(0n);
    expect(parts.get("b")).toBe(5n);

    const zero = allocateLargestRemainder(0n, [
      { id: "a", weight: fromInt(0n) },
      { id: "b", weight: fromInt(0n) },
    ]);
    expect(zero.get("a")).toBe(0n);

    expect(() =>
      allocateLargestRemainder(5n, [
        { id: "a", weight: fromInt(0n) },
        { id: "b", weight: fromInt(0n) },
      ]),
    ).toThrow(/all weights are zero/);
  });
});

describe("document uplift (TZ §6, FIN-T01 numbers)", () => {
  const lines = [{ id: "labor", weight: fromInt(11500n) }];

  it("MARKUP 20%: M(S × p)", () => {
    const r = applyUplift(lines, { mode: "MARKUP", percent: fromInt(20n) });
    expect(r.upliftTotal).toBe(2300n);
    expect(r.perLine.get("labor")).toBe(2300n);
  });

  it("MARGIN 20%: M(S/(1−p)) − S → 14375 − 11500", () => {
    const r = applyUplift(lines, { mode: "MARGIN", percent: fromInt(20n) });
    expect(r.upliftTotal).toBe(2875n); // 11500/0.8 = 14375
  });

  it("margin ≥ 100% is refused (N-03)", () => {
    expect(() => applyUplift(lines, { mode: "MARGIN", percent: fromInt(100n) })).toThrow(/100%/);
  });

  it("zero base gives zero uplift", () => {
    const r = applyUplift([{ id: "a", weight: fromInt(0n) }], { mode: "MARKUP", percent: fromInt(20n) });
    expect(r.upliftTotal).toBe(0n);
  });
});

describe("document discount (TZ §6)", () => {
  it("PERCENT discounts the base once", () => {
    const r = applyDocumentDiscount([{ id: "a", weight: fromInt(14900n) }], {
      mode: "PERCENT",
      value: fromDecimalString("10"),
    });
    expect(r.discountTotal).toBe(1490n);
  });

  it("a fixed discount above the base is clamped with a warning flag", () => {
    const r = applyDocumentDiscount([{ id: "a", weight: fromInt(14900n) }], {
      mode: "FIXED",
      value: fromInt(15000n),
    });
    expect(r.discountTotal).toBe(14900n);
    expect(r.clamped).toBe(true);
  });

  it("per-line shares sum exactly and never go negative", () => {
    const r = applyDocumentDiscount(
      [
        { id: "a", weight: fromInt(10000n) },
        { id: "b", weight: fromInt(4900n) },
      ],
      { mode: "FIXED", value: fromInt(149n) },
    );
    const total = (r.perLine.get("a") ?? 0n) + (r.perLine.get("b") ?? 0n);
    expect(total).toBe(149n);
  });
});
