/**
 * Test-only helper (v5.1): the decoded text-drawing operators of every page
 * of a PDF, so the mode tests can assert the DEMO watermark layer directly.
 * Imported by tests only — never by app code, so pdf-lib never enters the
 * app bundle through it.
 */

import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";

export async function pageTextStreams(bytes: Uint8Array): Promise<string[]> {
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
    // pdf-lib encodes custom-font text runs as hex glyph codes (<44454D4F> = "DEMO") —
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
