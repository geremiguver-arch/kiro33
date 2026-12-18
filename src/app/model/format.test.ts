/**
 * Byte-size formatting for the storage estimate (v3 stage 1).
 */

import { describe, expect, it } from "vitest";
import { formatBytes, formatDate, formatMinorPlain } from "./format";

describe("formatMinorPlain (v3 stage 2: no float in money paths)", () => {
  it("renders exact major.minor from integer minor units", () => {
    expect(formatMinorPlain(0n)).toBe("0.00");
    expect(formatMinorPlain(1n)).toBe("0.01");
    expect(formatMinorPlain(99n)).toBe("0.99");
    expect(formatMinorPlain(123456n)).toBe("1234.56");
  });

  it("renders negatives without float rounding", () => {
    expect(formatMinorPlain(-123456n)).toBe("-1234.56");
    expect(formatMinorPlain(-1n)).toBe("-0.01");
  });

  it("is exact at and beyond 2^53 minor units (the float-precision boundary)", () => {
    // 2^53 = 9007199254740992 minor → 90071992547409.92 major.
    expect(formatMinorPlain(9007199254740992n)).toBe("90071992547409.92");
    expect(formatMinorPlain(12345678901234567n)).toBe("123456789012345.67");
    expect(formatMinorPlain(10n ** 15n)).toBe("10000000000000.00");
  });
});

describe("formatBytes (v3 storage estimate)", () => {
  it("renders the unit ladder", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(999)).toBe("999 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5 MB");
    expect(formatBytes(1024 * 1024 * 1024)).toBe("1.00 GB");
    expect(formatBytes(3.75 * 1024 * 1024 * 1024)).toBe("3.75 GB");
  });
});

describe("formatDate (v4 trash listing: deletion date)", () => {
  // Noon UTC, so any timezone offset within ±12 h stays on the same date.
  const NOON = "2026-12-18T12:00:00Z";

  it("renders a medium localized date", () => {
    expect(formatDate(NOON, "en-US")).toBe("Dec 18, 2026");
  });

  it("follows the UI locale, not the host default", () => {
    const ru = formatDate(NOON, "ru-RU");
    expect(ru).toContain("2026");
    expect(ru).toContain("18");
    expect(ru).not.toBe(formatDate(NOON, "en-US"));
  });
});
