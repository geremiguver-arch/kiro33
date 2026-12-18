/**
 * Share tests (§9.2): file sharing when the platform supports it, download
 * fallback when not, cancel never triggering a second action, and error
 * falling back to download. The navigator is injected; nothing touches a
 * real browser.
 */

import { describe, expect, it } from "vitest";
import { shareOrDownloadPdf, type FileSharer } from "./share";
import { estimatePdfFilename } from "../pdf/estimatePdfInput";

const BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
const NAME = "smeta-2026-12-18-abcd1234.pdf";

function makeSharer(can: boolean, result: "ok" | "abort" | "error"): { sharer: FileSharer; shared: number[] } {
  const shared: number[] = [];
  return {
    sharer: {
      canShare: () => can,
      share: async () => {
        shared.push(1);
        if (result === "abort") throw new DOMException("user cancelled", "AbortError");
        if (result === "error") throw new TypeError("no handler");
      },
    },
    shared,
  };
}

describe("shareOrDownloadPdf", () => {
  it("shares when the platform accepts files", async () => {
    const { sharer, shared } = makeSharer(true, "ok");
    const outcome = await shareOrDownloadPdf(BYTES, NAME, sharer, () => {
      throw new Error("download must not run");
    });
    expect(outcome).toBe("shared");
    expect(shared).toHaveLength(1);
  });

  it("downloads when file sharing is unsupported", async () => {
    const { sharer, shared } = makeSharer(false, "ok");
    let downloaded = "";
    const outcome = await shareOrDownloadPdf(BYTES, NAME, sharer, (bytes, filename) => {
      downloaded = filename;
      expect(bytes).toBe(BYTES);
    });
    expect(outcome).toBe("downloaded");
    expect(downloaded).toBe(NAME);
    expect(shared).toHaveLength(0);
  });

  it("a user cancel ends the flow with no second action", async () => {
    const { sharer, shared } = makeSharer(true, "abort");
    const outcome = await shareOrDownloadPdf(BYTES, NAME, sharer, () => {
      throw new Error("download must not run after a cancel");
    });
    expect(outcome).toBe("cancelled");
    expect(shared).toHaveLength(1);
  });

  it("a share error falls back to download", async () => {
    const { sharer, shared } = makeSharer(true, "error");
    let downloaded = false;
    const outcome = await shareOrDownloadPdf(BYTES, NAME, sharer, () => {
      downloaded = true;
    });
    expect(outcome).toBe("downloaded");
    expect(downloaded).toBe(true);
    expect(shared).toHaveLength(1);
  });
});

describe("estimatePdfFilename (§9.2)", () => {
  it("uses the smeta-YYYY-MM-DD-<short-id> pattern without contacts", () => {
    const name = estimatePdfFilename("2026-12-18T10:00:00.000Z", "f3a17c02-9a11-4c55-8f3a-long-uuid");
    expect(name).toBe("smeta-2026-12-18-f3a17c02.pdf");
  });
});
