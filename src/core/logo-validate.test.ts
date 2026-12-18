/**
 * Logo validation tests — the adapted donor logo-validate.test.ts (§13.2).
 * Uint8Array instead of Buffer; the size cap is 1 MiB per TZ §7.2.
 */

import { describe, expect, it } from "vitest";
import { checkLogoBytes } from "./logo-validate";

/** Minimal real PNG header (magic bytes + IHDR length/type is enough for the check). */
const PNG_BYTES = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPG_BYTES = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s);

describe("checkLogoBytes", () => {
  it("accepts a PNG by magic bytes", () => {
    expect(checkLogoBytes(PNG_BYTES)).toEqual({ ok: true, format: "png" });
  });

  it("accepts a JPEG by magic bytes", () => {
    expect(checkLogoBytes(JPG_BYTES)).toEqual({ ok: true, format: "jpg" });
  });

  it.each([
    ["SVG with an onload bypass", utf8('<svg/onload=alert(1) xmlns="http://www.w3.org/2000/svg">')],
    ["SVG with a javascript: href", utf8('<a href="javascript:alert(1)">x</a>')],
    ["SVG with a script block", utf8("<svg><script>alert(1)</script></svg>")],
    ["plain text", utf8("hello")],
    ["HTML masquerading as a logo", utf8("<html><body>hi</body></html>")],
  ])(`rejects %s (LOGO_BAD_TYPE)`, (_name, bytes) => {
    expect(checkLogoBytes(bytes)).toEqual({ ok: false, code: "LOGO_BAD_TYPE" });
  });

  it("a PNG-header file with trailing junk is a PNG — the payload cannot execute as SVG", () => {
    const payload = utf8("<svg/onload=alert(1)>");
    const polyglot = new Uint8Array(PNG_BYTES.length + payload.length);
    polyglot.set(PNG_BYTES, 0);
    polyglot.set(payload, PNG_BYTES.length);
    expect(checkLogoBytes(polyglot)).toEqual({ ok: true, format: "png" });
  });

  it("rejects an oversized file before looking at content (1 MiB, TZ §7.2)", () => {
    const big = new Uint8Array(1 * 1024 * 1024 + 1).fill(0x89);
    expect(checkLogoBytes(big)).toEqual({ ok: false, code: "LOGO_TOO_LARGE" });
  });

  it("accepts a file exactly at the 1 MiB cap", () => {
    const atLimit = new Uint8Array(1 * 1024 * 1024);
    atLimit.set(PNG_BYTES, 0);
    expect(checkLogoBytes(atLimit)).toEqual({ ok: true, format: "png" });
  });

  it("rejects an empty file", () => {
    expect(checkLogoBytes(new Uint8Array(0))).toEqual({ ok: false, code: "LOGO_EMPTY" });
  });

  it("a fake .png extension with SVG content is rejected — extension never decides", () => {
    const fake = utf8('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>');
    expect(checkLogoBytes(fake)).toEqual({ ok: false, code: "LOGO_BAD_TYPE" });
  });
});
