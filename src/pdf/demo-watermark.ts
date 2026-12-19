/**
 * Demo PDF watermark (v5 stage 1): a translucent diagonal "DEMO" on EVERY
 * page, layered over the finished document bytes. render.ts — the PDF
 * engine — is untouched: the watermark is applied by the demo build only,
 * after the standard render, so reading the estimate stays unimpaired.
 */

import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { isDemoMode } from "../demo";

const TEXT = "DEMO";
const SIZE = 96;
/** Low-contrast gray at low opacity: visible, never blocks the numbers. */
const COLOR = rgb(0.4, 0.4, 0.4);
const OPACITY = 0.18;

/**
 * v5.1: the ONE demo gate over finished PDF bytes — every export path
 * (PdfScreen preview, ResultScreen share/download) goes through it, so no
 * demo exit can hand out unmarked bytes. The full build is a pass-through.
 */
export async function maybeAddDemoWatermark(bytes: Uint8Array): Promise<Uint8Array> {
  return isDemoMode() ? addDemoWatermark(bytes) : bytes;
}

/** Applies the demo watermark to every page of a rendered PDF. */
export async function addDemoWatermark(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  // Standard Helvetica keeps this layer independent of the Noto embed.
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const width = font.widthOfTextAtSize(TEXT, SIZE);
  // Center a 45° diagonal: the text box rotated occupies a square of side width·cos45°.
  const diagonal = width * Math.SQRT1_2;
  for (const page of doc.getPages()) {
    page.drawText(TEXT, {
      x: (page.getWidth() - diagonal) / 2,
      y: (page.getHeight() - diagonal) / 2,
      size: SIZE,
      font,
      color: COLOR,
      opacity: OPACITY,
      rotate: degrees(45),
    });
  }
  return doc.save();
}
