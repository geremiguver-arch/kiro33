/**
 * Client-side PDF rendering (F-10, §9.2 OUT-01): US Letter for the US
 * profile, generated entirely on the device with pdf-lib (MIT). The standard
 * base-14 Helvetica faces are used — all MVP content is en-US/ASCII, so no
 * font binary ships and no network request is ever made.
 *
 * Every rendered number comes from the PdfEstimateData built over the core
 * snapshot; this module only draws. Empty profile fields are hidden (§9.2);
 * a draft document carries its marking on every page.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { type PdfEstimateData } from "./estimatePdfData";
import { formatMoneyMinor } from "../app/model/format";
import type { MinorUnit } from "../core/money";

const PAGE_W = 612; // US Letter points
const PAGE_H = 792;
const MARGIN = 48;
const CONTENT_W = PAGE_W - 2 * MARGIN;
const BOTTOM_LIMIT = 64;
const LINE = 14;

const ink = rgb(0.1, 0.1, 0.1);
const muted = rgb(0.45, 0.45, 0.45);
const accent = rgb(0.15, 0.35, 0.65);
const draftRed = rgb(0.75, 0.15, 0.15);

/** Money in the document's regional snapshot format (F-14). */
function fmtMoney(data: PdfEstimateData, value: MinorUnit | null): string {
  return formatMoneyMinor(value, data.currency, data.formatLocale);
}

/** WinAnsi-safe text (base-14 Helvetica): anything it cannot encode becomes "?". */
const WINANSI_EXTRA = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152,
  0x017d, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a,
  0x0153, 0x017e, 0x0178,
]);

function safe(text: string): string {
  return [...text]
    .map((ch) => {
      const cp = ch.codePointAt(0)!;
      return (cp >= 0x20 && cp <= 0xff) || WINANSI_EXTRA.has(cp) ? ch : "?";
    })
    .join("");
}

interface DrawState {
  readonly doc: PDFDocument;
  page: PDFPage;
  readonly font: PDFFont;
  readonly bold: PDFFont;
  y: number;
  readonly draft: boolean;
  readonly pages: PDFPage[];
}

function newPage(state: DrawState): void {
  const page = state.doc.addPage([PAGE_W, PAGE_H]);
  state.pages.push(page);
  state.page = page;
  state.y = PAGE_H - MARGIN;
  // Draft marking on every page of an incomplete estimate (§9.2).
  if (state.draft) drawDraftBanner(state);
}

function need(state: DrawState, height: number): void {
  if (state.y - height < BOTTOM_LIMIT) newPage(state);
}

interface DrawOpts {
  size: number;
  bold?: boolean;
  color?: ReturnType<typeof rgb>;
  x?: number;
  width?: number;
  align?: "left" | "right" | undefined;
}

function draw(state: DrawState, text: string, opts: DrawOpts): void {
  const font = opts.bold ? state.bold : state.font;
  const content = safe(text);
  let x = opts.x ?? MARGIN;
  if (opts.align === "right" && opts.width !== undefined) {
    x = opts.x! + opts.width - font.widthOfTextAtSize(content, opts.size);
  }
  state.page.drawText(content, { x, y: state.y, size: opts.size, font, color: opts.color ?? ink });
}

function drawTableHeader(state: DrawState, headers: { text: string; width: number; align?: "left" | "right" | undefined }[]): void {
  need(state, LINE);
  for (const h of headers) {
    draw(state, h.text, { size: 9, bold: true, color: muted, align: h.align, width: h.width, x: columnX(headers, h) });
  }
  state.y -= 4;
  state.page.drawLine({
    start: { x: MARGIN, y: state.y },
    end: { x: PAGE_W - MARGIN, y: state.y },
    thickness: 0.5,
    color: muted,
  });
  state.y -= LINE - 4;
}

function columnX(headers: { width: number }[], header: { width: number }): number {
  let x = MARGIN;
  for (const h of headers) {
    if (h === header) return x;
    x += h.width;
  }
  return x;
}

const COLUMNS = { label: 286, qty: 76, unit: 46, price: 92, amount: 64 };

/**
 * Renders the document and returns the serialized PDF bytes.
 * Pure with respect to its input: same data → same bytes.
 */
export async function renderEstimatePdf(data: PdfEstimateData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle("Estimate");
  doc.setProducer("SmetaMaster");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const state: DrawState = { doc, page: undefined as unknown as PDFPage, font, bold, y: 0, draft: data.draft, pages: [] };
  newPage(state);

  // Header block.
  draw(state, "Estimate", { size: 20, bold: true, color: accent });
  state.y -= 18;

  const headerLines: [string | null, boolean][] = [
    [data.contractor.name, data.contractor.name !== ""],
    [data.contractor.phone, data.contractor.phone !== ""],
    [data.contractor.email, data.contractor.email !== ""],
    [data.project.name, true],
    [`Client: ${data.project.clientName}`, data.project.clientName !== null],
    [data.project.address, data.project.address !== null],
  ];
  for (const [text, show] of headerLines) {
    if (!show || text === null) continue;
    draw(state, text, { size: 10, color: muted });
    state.y -= LINE;
  }
  draw(state, data.documentDate, { size: 10, color: muted });
  state.y -= 10;

  // Rooms → works → grouped lines (F-08).
  for (const room of data.rooms) {
    need(state, LINE * 3);
    draw(state, room.roomName, { size: 13, bold: true, color: accent });
    state.y -= LINE + 2;

    for (const work of room.works) {
      need(state, LINE * 3);
      draw(state, work.title, { size: 11, bold: true });
      state.y -= LINE;
      drawTableHeader(state, [
        { text: "Description", width: COLUMNS.label },
        { text: "Qty", width: COLUMNS.qty, align: "right" },
        { text: "Unit", width: COLUMNS.unit },
        { text: "Unit price", width: COLUMNS.price, align: "right" },
        { text: "Amount", width: COLUMNS.amount, align: "right" },
      ]);

      for (const group of work.groups) {
        need(state, LINE * 2);
        draw(state, group.title, { size: 10, bold: true, color: muted });
        state.y -= LINE;
        for (const row of group.rows) {
          need(state, LINE);
          const cells: [string, number, "left" | "right"][] = [
            [row.label, COLUMNS.label, "left"],
            [row.qty, COLUMNS.qty, "right"],
            [row.unit, COLUMNS.unit, "left"],
            [row.unitPrice, COLUMNS.price, "right"],
            [row.amount, COLUMNS.amount, "right"],
          ];
          let x = MARGIN;
          for (const [text, width, align] of cells) {
            draw(state, text, { size: 9, x, width, align });
            x += width;
          }
          state.y -= LINE - 2;
        }
        need(state, LINE);
        draw(state, `${group.title} total`, { size: 9, bold: true, x: MARGIN + COLUMNS.label + COLUMNS.qty + COLUMNS.unit, width: COLUMNS.price + COLUMNS.amount, align: "left" });
        draw(state, fmtMoney(data, group.totalMinor), { size: 9, bold: true, x: MARGIN + COLUMNS.label + COLUMNS.qty + COLUMNS.unit + COLUMNS.price, width: COLUMNS.amount, align: "right" });
        state.y -= LINE;
      }
      need(state, LINE);
      draw(state, `${work.title} — total`, { size: 10, bold: true });
      draw(state, fmtMoney(data, work.totalMinor), { size: 10, bold: true, x: MARGIN + CONTENT_W - COLUMNS.amount, width: COLUMNS.amount, align: "right" });
      state.y -= LINE;
    }
  }

  // Document totals (F-08): groups, then markup / discount / total.
  need(state, LINE * (data.groupTotals.length + 5));
  state.page.drawLine({ start: { x: MARGIN, y: state.y }, end: { x: PAGE_W - MARGIN, y: state.y }, thickness: 0.7, color: muted });
  state.y -= LINE;
  for (const group of data.groupTotals) {
    draw(state, group.title, { size: 9, color: muted });
    draw(state, fmtMoney(data, group.totalMinor), { size: 9, color: muted, x: MARGIN + CONTENT_W - COLUMNS.amount, width: COLUMNS.amount, align: "right" });
    state.y -= LINE - 2;
  }
  drawTotalRow(state, "Subtotal", fmtMoney(data, data.subtotalMinor), false);
  if (data.markupMinor !== 0n) drawTotalRow(state, "Markup", fmtMoney(data, data.markupMinor), false);
  if (data.discountMinor !== 0n) drawTotalRow(state, "Discount", `-${fmtMoney(data, data.discountMinor)}`, false);

  // Tax (§6.2): the localized name; the total adds tax only for EXCLUSIVE.
  if (data.taxMode !== "NONE" && data.docNetMinor !== null) {
    drawTotalRow(state, "Total (before tax)", fmtMoney(data, data.docNetMinor), false);
    drawTotalRow(
      state,
      data.taxIncluded ? `${data.taxLabel} (${data.currency}, incl.)` : data.taxLabel,
      data.taxMinor === null ? "—" : fmtMoney(data, data.taxMinor),
      false,
    );
    if (data.taxMinor === null) {
      drawTotalRow(state, "Tax incomplete — rate missing", "—", true);
      need(state, LINE);
    }
  }

  if (data.totalMinor === null) {
    drawTotalRow(state, "Known part", fmtMoney(data, data.knownPartMinor), true);
    drawTotalRow(
      state,
      `${data.unevaluatedLines} line(s) without a price`,
      "—",
      true,
    );
  } else {
    drawTotalRow(state, "Total", fmtMoney(data, data.totalMinor), true);
  }

  // Draft reasons are printed, never hidden (§9.2, N-04).
  if (data.draft) {
    state.y -= LINE;
    for (const reason of data.draftReasons.slice(0, 12)) {
      need(state, LINE);
      draw(state, `• ${reason}`, { size: 8, color: draftRed });
      state.y -= LINE - 3;
    }
  }

  // Page numbers after pagination is known.
  state.pages.forEach((page, i) => {
    page.drawText(safe(`Page ${i + 1} of ${state.pages.length}`), {
      x: PAGE_W - MARGIN - font.widthOfTextAtSize(`Page ${i + 1} of ${state.pages.length}`, 8),
      y: 36,
      size: 8,
      font,
      color: muted,
    });
  });

  return doc.save();
}

function drawTotalRow(state: DrawState, label: string, value: string, strong: boolean): void {
  need(state, LINE);
  draw(state, label, { size: strong ? 11 : 9.5, bold: strong });
  draw(state, value, { size: strong ? 11 : 9.5, bold: strong, x: MARGIN + CONTENT_W - COLUMNS.amount, width: COLUMNS.amount, align: "right" });
  state.y -= LINE - (strong ? 0 : 2);
}

function drawDraftBanner(state: DrawState): void {
  draw(state, "DRAFT — preliminary estimate, not a final quote", { size: 11, bold: true, color: draftRed });
  state.y -= LINE + 4;
}
