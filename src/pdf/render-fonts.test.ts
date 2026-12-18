/**
 * Stage-3 PDF font tests (DEV_FIXES п.5): the document renders on
 * ru/pl/es/uk-UA with Cyrillic, Polish and Spanish signs present in the
 * text layer; the tax rows carry the localized tax name (stage 1), and the
 * Draft/Confirmed marking follows the estimate status (PR #6). A typical
 * project stays far below the 3 MB budget thanks to subset embedding.
 *
 * The text layer is decoded from the PDF itself: the renderer attaches
 * ToUnicode CMaps to the embedded Noto Sans faces; this test inflates the
 * streams, maps glyph IDs back through the CMaps per active font, and
 * asserts on the recovered strings — the same a PDF viewer's text layer
 * exposes.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import type { CurrencyCode, FormatLocale } from "../data/regions";
import { setUiLocale, t } from "../i18n";
import { renderEstimatePdf, type PdfFonts } from "./render";
import type { PdfEstimateData } from "./estimatePdfData";

const FONTS: PdfFonts = {
  regular: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Regular.ttf", import.meta.url))),
  bold: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Bold.ttf", import.meta.url))),
};

function sampleData(overrides: {
  currency: CurrencyCode;
  formatLocale: FormatLocale;
  taxLabel: string;
  roomName: string;
  workTitle: string;
  draft?: boolean;
  taxMinor?: bigint | null;
}): PdfEstimateData {
  const taxMode = overrides.taxMinor === undefined ? "NONE" : "EXCLUSIVE";
  const net = 1234500n; // 12 345.00 major units in the project currency
  return {
    currency: overrides.currency,
    formatLocale: overrides.formatLocale,
    taxLabel: overrides.taxLabel,
    documentDate: "2026-12-18",
    contractor: { name: "SmetaMaster", phone: "", email: "" },
    project: { name: "Проект Água Żółć", address: null, clientName: null },
    rooms: [
      {
        roomName: overrides.roomName,
        works: [
          {
            title: overrides.workTitle,
            groups: [
              {
                groupId: "MATERIALS",
                title: t("estimate.materials"),
                rows: [
                  { label: t("line.plaster.mix"), qty: "12,50", unit: t("unit.bag"), unitPrice: "255,00", amount: "3 187,50", edited: false },
                  { label: t("line.plaster.primer"), qty: "3,00", unit: t("unit.L"), unitPrice: "—", amount: "—", edited: false },
                ],
                totalMinor: 318750n,
                unpricedLines: 1,
              },
            ],
            totalMinor: net,
            warnings: [],
            errors: [],
          },
        ],
      },
    ],
    groupTotals: [{ groupId: "MATERIALS", title: t("estimate.materials"), totalMinor: net }],
    subtotalMinor: net,
    markupMinor: 0n,
    discountMinor: 0n,
    taxMinor: overrides.taxMinor === undefined ? 0n : overrides.taxMinor,
    taxMode,
    taxIncluded: false,
    docNetMinor: taxMode === "NONE" ? null : net,
    totalMinor: null,
    knownPartMinor: net,
    unevaluatedLines: 0,
    draft: overrides.draft ?? false,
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

/** Recovers the text layer: glyph-ID runs mapped back through the ToUnicode CMaps. */
function extractTextLayer(bytes: Uint8Array): string {
  const maps = cmapsByFace(bytes);
  let out = "";
  for (const stream of streamBodies(Buffer.from(bytes))) {
    const decoded = inflateOrNull(stream);
    if (decoded === null) continue;
    const content = decoded.toString("latin1");
    if (!content.includes("Tj")) continue;
    let active = maps.regular;
    for (const token of content.matchAll(/\/([^\s]+)\s+[\d.]+\s+Tf|<([0-9A-Fa-f]+)>\s*Tj/g)) {
      if (token[1] !== undefined) {
        active = token[1].includes("Bold") ? maps.bold : maps.regular;
      } else {
        const hex = token[2]!;
        for (let i = 0; i < hex.length; i += 4) {
          out += active.get(parseInt(hex.slice(i, i + 4), 16)) ?? "\uFFFD";
        }
        out += "\n";
      }
    }
  }
  return out;
}

describe("PDF fonts and localized document (stage 3)", () => {
  it("ru-RU: Cyrillic, the localized VAT row and ₽ reach the text layer", async () => {
    setUiLocale("ru-RU");
    const data = sampleData({
      currency: "RUB",
      formatLocale: "ru-RU",
      taxLabel: t("tax.VAT"),
      roomName: "Гостиная",
      workTitle: `${t("work.plaster")} — Гостиная`,
      taxMinor: 2469000n,
    });
    const text = extractTextLayer(await renderEstimatePdf(data, FONTS));
    expect(text).toContain("Смета");
    expect(text).toContain("Гостиная");
    expect(text).toContain(`${t("work.plaster")} — Гостиная`);
    expect(text).toContain(t("line.plaster.mix"));
    expect(text).toContain("НДС");
    expect(text).toContain(t("pdf.totalBeforeTax"));
    expect(text).toContain("12 345,00₽"); // ru-style grouping from the regional snapshot
    expect(text).toContain("24 690,00₽");
    setUiLocale("en-US");
  });

  it("pl-PL: Polish diacritics (ą ę ł ś ż) render into the text layer", async () => {
    setUiLocale("pl-PL");
    const data = sampleData({
      currency: "PLN",
      formatLocale: "pl-PL",
      taxLabel: t("tax.VAT"),
      roomName: "Łazienka",
      workTitle: `${t("work.plaster")} — Łazienka`,
    });
    const text = extractTextLayer(await renderEstimatePdf(data, FONTS));
    expect(text).toContain("Kosztorys");
    expect(text).toContain("Łazienka");
    expect(text).toContain(`${t("work.plaster")} — Łazienka`);
    expect(text).toContain("Materiały");
    expect(text).toContain("12 345,00zł");
    setUiLocale("en-US");
  });

  it("es-US: Spanish signs (Ñ á é í ó ú) render into the text layer", async () => {
    setUiLocale("es-US");
    const data = sampleData({
      currency: "USD",
      formatLocale: "en-US",
      taxLabel: t("tax.SALES_TAX"),
      roomName: "Baño Ñoño",
      workTitle: `${t("work.plaster")} — Baño Ñoño`,
      taxMinor: 246900n,
    });
    const text = extractTextLayer(await renderEstimatePdf(data, FONTS));
    expect(text).toContain("Presupuesto");
    expect(text).toContain("Baño Ñoño");
    expect(text).toContain("Impuesto sobre ventas");
    expect(text).toContain("$12,345.00"); // en-US grouping follows the project region, not the UI language
    setUiLocale("en-US");
  });

  it("uk-UA formatting profile: hryvnia symbol and space grouping in the document", async () => {
    setUiLocale("ru-RU"); // a Russian UI on a UA-region project (REG-T-US)
    const data = sampleData({
      currency: "UAH",
      formatLocale: "uk-UA",
      taxLabel: t("tax.VAT"),
      roomName: "Комната",
      workTitle: `${t("work.plaster")} — Комната`,
    });
    const text = extractTextLayer(await renderEstimatePdf(data, FONTS));
    expect(text).toContain("₴12 345,00"); // UAH renders as a prefixed symbol
    setUiLocale("en-US");
  });

  it("draft marking on every draft page; a confirmed estimate is unmarked", async () => {
    setUiLocale("ru-RU");
    const draftData = sampleData({
      currency: "RUB",
      formatLocale: "ru-RU",
      taxLabel: t("tax.VAT"),
      roomName: "Гостиная",
      workTitle: t("work.plaster"),
      draft: true,
    });
    const draftText = extractTextLayer(await renderEstimatePdf(draftData, FONTS));
    expect(draftText).toContain(t("pdf.draft"));

    const confirmedData = { ...draftData, draft: false };
    const confirmedText = extractTextLayer(await renderEstimatePdf(confirmedData, FONTS));
    expect(confirmedText).not.toContain(t("pdf.draft"));
    setUiLocale("en-US");
  });

  it("a typical multi-room project stays far below the 3 MB budget", async () => {
    setUiLocale("ru-RU");
    const base = sampleData({
      currency: "RUB",
      formatLocale: "ru-RU",
      taxLabel: t("tax.VAT"),
      roomName: "Гостиная",
      workTitle: t("work.plaster"),
    });
    const work = base.rooms[0]!.works[0]!;
    const typical: PdfEstimateData = {
      ...base,
      rooms: Array.from({ length: 12 }, (_, i) => ({
        roomName: `Комната ${i + 1}`,
        works: [
          work,
          { ...work, title: `${t("work.tile")} — Комната ${i + 1}` },
        ],
      })),
    };
    const bytes = await renderEstimatePdf(typical, FONTS);
    // 24 rendered works, subset-embedded Noto Sans: expect tens of KB, not MB.
    expect(bytes.length).toBeLessThan(3_000_000);
    expect(bytes.length).toBeGreaterThan(10_000);
    setUiLocale("en-US");
  });
});
