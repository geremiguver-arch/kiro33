/**
 * v7 stage D header/footer tests: the stylized running header (logo mark,
 * project name, gold rule) and the footer (brand + date, page numbers over a
 * gold hairline) reach the document without touching the layout logic —
 * the numbers themselves are covered verbatim by estimatePdf/render-fonts
 * tests. The text layer is recovered the same way render-fonts.test.ts does:
 * glyph-ID runs mapped back through the attached ToUnicode CMaps.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { renderEstimatePdf, type PdfFonts } from "./render";
import type { PdfEstimateData } from "./estimatePdfData";

const FONTS: PdfFonts = {
  regular: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Regular.ttf", import.meta.url))),
  bold: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Bold.ttf", import.meta.url))),
};

const LOGO_PNG = new Uint8Array(readFileSync(new URL("../../public/icons/icon-192.png", import.meta.url)));

function sampleData(projectName: string, rooms: number): PdfEstimateData {
  const net = 1234500n;
  return {
    currency: "USD",
    formatLocale: "en-US",
    taxLabel: "Sales tax",
    documentDate: "December 18, 2026",
    contractor: { name: "Pro Finish LLC", phone: "", email: "" },
    project: { name: projectName, address: null, clientName: null },
    rooms: Array.from({ length: rooms }, (_, i) => ({
      roomName: `Room ${i + 1}`,
      works: [
        {
          title: "Plastering",
          groups: [
            {
              groupId: "MATERIALS",
              title: "Materials",
              rows: [
                { label: "Plaster mix", qty: "12,50", unit: "bag", unitPrice: "255,00", amount: "3 187,50", edited: false },
              ],
              totalMinor: 318750n,
              unpricedLines: 0,
            },
          ],
          totalMinor: net,
          warnings: [],
          errors: [],
        },
      ],
    })),
    groupTotals: [{ groupId: "MATERIALS", title: "Materials", totalMinor: net }],
    subtotalMinor: net,
    markupMinor: 0n,
    discountMinor: 0n,
    taxMinor: 0n,
    taxMode: "NONE",
    taxIncluded: false,
    docNetMinor: null,
    totalMinor: net,
    knownPartMinor: net,
    unevaluatedLines: 0,
    draft: false,
    draftReasons: [],
  };
}

interface FaceCMaps {
  regular: Map<number, string>;
  bold: Map<number, string>;
}

function streamBodies(buf: Buffer): Buffer[] {
  const bodies: Buffer[] = [];
  let pos = 0;
  for (;;) {
    const start = buf.indexOf("stream", pos);
    if (start < 0) break;
    let body = start + 6;
    if (buf[body] === 0x0d) body += 1;
    if (buf[body] === 0x0a) body += 1;
    const end = buf.indexOf("endstream", body);
    if (end < 0) break;
    bodies.push(buf.subarray(body, end));
    pos = end + 9;
  }
  return bodies;
}

function inflateOrNull(raw: Buffer): Buffer | null {
  try {
    return inflateSync(raw);
  } catch {
    return null; // font binaries and non-flate streams
  }
}

function cmapsByFace(bytes: Uint8Array): FaceCMaps {
  const buf = Buffer.from(bytes);
  const latin = buf.toString("latin1");
  const maps: FaceCMaps = { regular: new Map(), bold: new Map() };
  const fontDictPattern = /\/BaseFont \/NotoSans-(Regular|Bold)-\d+[\s\S]{0,8000}?\/ToUnicode (\d+) 0 R/g;
  for (const match of latin.matchAll(fontDictPattern)) {
    const face = match[1] === "Regular" ? "regular" : "bold";
    const objStart = latin.indexOf(`${match[2]} 0 obj`);
    if (objStart < 0) continue;
    const streamStart = latin.indexOf("stream", objStart);
    if (streamStart < 0) continue;
    let body = streamStart + 6;
    if (buf[body] === 0x0d) body += 1;
    if (buf[body] === 0x0a) body += 1;
    const streamEnd = buf.indexOf("endstream", body);
    const decoded = inflateOrNull(buf.subarray(body, streamEnd));
    if (decoded === null) continue;
    const cmap = new Map<number, string>();
    for (const pair of decoded.toString("latin1").matchAll(/<([0-9A-Fa-f]{4})>\s*<([0-9A-Fa-f]+)>/g)) {
      const hex = pair[2]!;
      let chars = "";
      for (let i = 0; i < hex.length; i += 4) chars += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
      cmap.set(parseInt(pair[1]!, 16), chars);
    }
    maps[face] = cmap;
  }
  return maps;
}

/** Per-page text layer (streams in order = pages in order). */
function extractTextLayers(bytes: Uint8Array): string[] {
  const maps = cmapsByFace(bytes);
  const pages: string[] = [];
  for (const stream of streamBodies(Buffer.from(bytes))) {
    const decoded = inflateOrNull(stream);
    if (decoded === null) continue;
    const content = decoded.toString("latin1");
    if (!content.includes("Tj")) continue;
    let text = "";
    let active = maps.regular;
    for (const token of content.matchAll(/\/([^\s]+)\s+[\d.]+\s+Tf|<([0-9A-Fa-f]+)>\s*Tj/g)) {
      if (token[1] !== undefined) {
        active = token[1].includes("Bold") ? maps.bold : maps.regular;
      } else {
        const hex = token[2]!;
        for (let i = 0; i < hex.length; i += 4) {
          text += active.get(parseInt(hex.slice(i, i + 4), 16)) ?? "\uFFFD";
        }
        text += "\n";
      }
    }
    if (text !== "") pages.push(text);
  }
  return pages;
}

describe("Stylized header (v7 stage D)", () => {
  it("carries the project name in the running header of every continuation page", async () => {
    const data = sampleData("Smith renovation", 30); // paginates
    const pages = extractTextLayers(await renderEstimatePdf(data, FONTS, LOGO_PNG));
    expect(pages.length).toBeGreaterThan(1);
    // Page 1 shows the full header; pages 2+ the slim running header.
    expect(pages[0]).toContain("Smith renovation");
    for (const page of pages.slice(1)) {
      expect(page).toContain("Smith renovation");
    }
  });

  it("embeds the app logo bitmap when its bytes are given", async () => {
    const bytes = await renderEstimatePdf(sampleData("Logo doc", 1), FONTS, LOGO_PNG);
    const latin = Buffer.from(bytes).toString("latin1");
    expect(latin).toContain("/Subtype /Image");
  });

  it("falls back to the vector navy/gold mark when no logo bytes exist", async () => {
    const bytes = await renderEstimatePdf(sampleData("Vector doc", 1), FONTS, undefined);
    const latin = Buffer.from(bytes).toString("latin1");
    expect(latin).not.toContain("/Subtype /Image");
  });
});

describe("Stylized footer (v7 stage D)", () => {
  it("shows the brand + document date on the left and the page label on the right", async () => {
    const pages = extractTextLayers(await renderEstimatePdf(sampleData("Footer doc", 1), FONTS));
    expect(pages).toHaveLength(1);
    expect(pages[0]).toContain("SmetaMaster · December 18, 2026");
    expect(pages[0]).toContain("Page 1 of 1");
  });

  it("numbers every page of a paginated estimate", async () => {
    const data = sampleData("Paginated doc", 30);
    const pages = extractTextLayers(await renderEstimatePdf(data, FONTS));
    const total = pages.length;
    for (let i = 0; i < total; i++) {
      expect(pages[i]).toContain(`Page ${i + 1} of ${total}`);
      expect(pages[i]).toContain("SmetaMaster · December 18, 2026");
    }
  });
});
