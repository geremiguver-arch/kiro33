/**
 * Demo watermark tests (v5 stage 1): the DEMO layer lands on EVERY page of
 * the finished document, the page count is unchanged, and the original
 * content survives (the watermark is additive).
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { addDemoWatermark } from "./demo-watermark";

/** Decoded text-drawing operators of every page (latin1 keeps PDF literals). */
async function pageStreams(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  const out: string[] = [];
  for (const page of doc.getPages()) {
    const contents = page.node.Contents();
    let text = "";
    if (contents instanceof PDFArray) {
      for (const ref of contents.asArray()) {
        const stream = doc.context.lookup(ref);
        if (stream instanceof PDFRawStream) text += new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
      }
    } else if (contents instanceof PDFRawStream) {
      text = new TextDecoder("latin1").decode(decodePDFRawStream(contents).decode());
    } else if (contents) {
      const stream = doc.context.lookup(contents as never);
      if (stream instanceof PDFRawStream) text = new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode());
    }
    // pdf-lib encodes text runs as hex glyph codes (<44454D4F> = "DEMO") —
    // fold them back into characters so the assertions read plainly.
    text = text.replace(/<([0-9A-Fa-f]+)>/g, (_, hex: string) => {
      let chars = "";
      for (let i = 0; i + 2 <= hex.length; i += 2) chars += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
      return chars;
    });
    out.push(text);
  }
  return out;
}

/** A minimal two-page document with a searchable original string. */
async function twoPagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont("Helvetica" as never);
  for (let i = 0; i < 2; i += 1) {
    const page = doc.addPage([612, 792]);
    page.drawText("Estimate page", { x: 48, y: 700, size: 12, font });
  }
  return doc.save();
}

describe("demo PDF watermark", () => {
  it("draws DEMO on every page", async () => {
    const out = await addDemoWatermark(await twoPagePdf());
    const pages = await pageStreams(out);
    expect(pages).toHaveLength(2);
    for (const text of pages) expect(text).toContain("DEMO");
  });

  it("keeps the original content readable and the page count intact", async () => {
    const original = await twoPagePdf();
    const out = await addDemoWatermark(original);
    const pages = await pageStreams(out);
    expect(pages).toHaveLength(2);
    for (const text of pages) expect(text).toContain("Estimate page");
  });

  it("composes with the real renderer bytes (Noto subset, US Letter)", async () => {
    const { renderEstimatePdf } = await import("./render");
    const { buildEstimatePdfData } = await import("./estimatePdfData");
    const { PDF_LABELER } = await import("./estimatePdfInput");
    const fonts = {
      regular: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Regular.ttf", import.meta.url))),
      bold: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Bold.ttf", import.meta.url))),
    };
    const data = buildEstimatePdfData({
      documentDate: "December 18, 2026",
      contractor: { name: "", phone: "", email: "" },
      project: { name: "P", address: null, clientName: null },
      rooms: [],
      labeler: PDF_LABELER,
      editedSuffix: "(edited)",
      currency: "USD",
      formatLocale: "en-US",
      taxLabel: "Sales tax",
    });
    const rendered = await renderEstimatePdf(data, fonts);
    const out = await addDemoWatermark(rendered);
    const pages = await pageStreams(out);
    expect(pages.length).toBeGreaterThanOrEqual(1);
    for (const text of pages) expect(text).toContain("DEMO");
  });
});
