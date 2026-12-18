/**
 * Byte-size formatting for the storage estimate (v3 stage 1).
 */

import { describe, expect, it } from "vitest";
import { formatBytes } from "./format";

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
