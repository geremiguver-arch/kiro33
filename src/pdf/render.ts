/**
 * Client-side PDF rendering (F-10, §9.2 OUT-01): US Letter for the US
 * profile, generated entirely on the device with pdf-lib (MIT) and
 * @pdf-lib/fontkit. The embedded Noto Sans faces (OFL 1.1, subset at embed
 * time) replace the base-14 Helvetica faces: Cyrillic, Polish and Spanish
 * diacritics render on every locale — the old WinAnsi limit is gone.
 *
 * pdf-lib encodes custom-font text runs as glyph IDs with no ToUnicode CMap,
 * which would leave the text layer unsearchable. The renderer builds a
 * ToUnicode CMap from the exact strings it drew and attaches it to each font
 * dict, so the document stays copyable/searchable (stage-3 PDF test).
 *
 * Every rendered number comes from the PdfEstimateData built over the core
 * snapshot; this module only draws. Empty profile fields are hidden (§9.2);
 * a draft document carries its marking on every page.
 */

import fontkit from "@pdf-lib/fontkit";
import {
  PDFDocument,
  PDFName,
  rgb,
  type PDFDict,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from "pdf-lib";
import type { Font as FontkitFont } from "@pdf-lib/fontkit";
import { t } from "../i18n";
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
/** v7 stage D: the app's navy + gold identity (styles.css --navy-surface / --gold). */
const navy = rgb(0x1a / 0xff, 0x2a / 0xff, 0x44 / 0xff);
const gold = rgb(0xd9 / 0xff, 0xa4 / 0xff, 0x41 / 0xff);
const goldStrong = rgb(0xb8 / 0xff, 0x84 / 0xff, 0x2c / 0xff);
const draftRed = rgb(0.75, 0.15, 0.15);

/** Money in the document's regional snapshot format (F-14). */
function fmtMoney(data: PdfEstimateData, value: MinorUnit | null): string {
  return formatMoneyMinor(value, data.currency, data.formatLocale);
}

/** Font faces shipped from the app origin (public/fonts, OFL 1.1). */
const FONT_PATHS = {
  regular: "/fonts/NotoSans-Regular.ttf",
  bold: "/fonts/NotoSans-Bold.ttf",
} as const;

export interface PdfFonts {
  readonly regular: Uint8Array;
  readonly bold: Uint8Array;
}

async function fetchFont(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font unavailable: ${url} (HTTP ${response.status})`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Loads the bundled Noto Sans faces; the service worker caches them after first use. */
export async function loadDefaultFonts(): Promise<PdfFonts> {
  const [regular, bold] = await Promise.all([fetchFont(FONT_PATHS.regular), fetchFont(FONT_PATHS.bold)]);
  return { regular, bold };
}

/** The app icon ships from the origin like the fonts; the SW precaches it. */
const LOGO_PATH = "/icons/icon-192.png";

/**
 * v7 stage D header logo: the app icon (navy + gold house). Decorative —
 * when it cannot load (e.g. node tests fetch no origin), the header keeps
 * its navy/gold look and falls back to the drawn vector mark.
 */
export async function loadDefaultLogo(): Promise<Uint8Array | null> {
  try {
    const response = await fetch(LOGO_PATH);
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

interface DrawState {
  readonly doc: PDFDocument;
  page: PDFPage;
  readonly font: PDFFont;
  readonly bold: PDFFont;
  readonly fontkitRegular: FontkitFont;
  readonly fontkitBold: FontkitFont;
  /** Every string drawn with each face — the ToUnicode coverage set. */
  readonly drawnRegular: Set<string>;
  readonly drawnBold: Set<string>;
  y: number;
  readonly draft: boolean;
  readonly pages: PDFPage[];
  /** Embedded app icon for the header; null falls back to the vector mark. */
  readonly logo: PDFImage | null;
  /** Project name shown in the continuation-page running header. */
  readonly projectName: string;
}

function newPage(state: DrawState): void {
  const page = state.doc.addPage([PAGE_W, PAGE_H]);
  state.pages.push(page);
  state.page = page;
  state.y = PAGE_H - MARGIN;
  // Draft marking on every page of an incomplete estimate (§9.2).
  if (state.draft) drawDraftBanner(state);
  // Running header on continuation pages, inside the top margin — the
  // content area and the pagination are unchanged.
  if (state.pages.length > 1) drawRunningHeader(state);
}

const RUN_SIZE = 8;

/**
 * Slim continuation-page header: project name + vector mark, inside the top
 * margin. Content on those pages starts at baseline PAGE_H−MARGIN (13 pt
 * room titles reach up to ≈ PAGE_H−37), so everything here stays above
 * PAGE_H−36 and the content area is untouched.
 */
function drawRunningHeader(state: DrawState): void {
  state.drawnRegular.add(state.projectName);
  state.page.drawText(state.projectName, {
    x: MARGIN,
    y: PAGE_H - 26,
    size: RUN_SIZE,
    font: state.font,
    color: muted,
  });
  state.page.drawLine({
    start: { x: MARGIN, y: PAGE_H - 34 },
    end: { x: PAGE_W - MARGIN, y: PAGE_H - 34 },
    thickness: 0.5,
    color: gold,
  });
  drawLogoMark(state, state.page, PAGE_W - MARGIN - 12, PAGE_H - 32, 12);
}

/**
 * The header logo: the embedded app icon, or a drawn navy/gold mark when
 * the bitmap is unavailable (decorative element, never a failure).
 */
function drawLogoMark(state: DrawState, page: PDFPage, x: number, y: number, size: number): void {
  if (state.logo !== null) {
    page.drawImage(state.logo, { x, y, width: size, height: size });
    return;
  }
  page.drawRectangle({ x, y, width: size, height: size, color: navy });
  const inset = size * 0.25;
  page.drawRectangle({ x: x + inset, y: y + inset, width: size - 2 * inset, height: size - 2 * inset, color: gold });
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
  const bold = opts.bold === true;
  const font = bold ? state.bold : state.font;
  (bold ? state.drawnBold : state.drawnRegular).add(text);
  let x = opts.x ?? MARGIN;
  if (opts.align === "right" && opts.width !== undefined) {
    x = opts.x! + opts.width - font.widthOfTextAtSize(text, opts.size);
  }
  state.page.drawText(text, { x, y: state.y, size: opts.size, font, color: opts.color ?? ink });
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

/** One code point as UTF-16BE hex (surrogate pairs for astral characters). */
function utf16beHex(codePoint: number): string {
  const units = codePoint > 0xffff
    ? [0xd800 + ((codePoint - 0x10000) >> 10), 0xdc00 + ((codePoint - 0x10000) & 0x3ff)]
    : [codePoint];
  return units.map((u) => u.toString(16).padStart(4, "0")).join("").toUpperCase();
}

/** Identity-H companion CMap: extracted text maps back to Unicode (stage-3 PDF test). */
function toUnicodeCMap(mapping: ReadonlyMap<number, string>): string {
  const entries = [...mapping.entries()].sort((a, b) => a[0] - b[0]);
  const blocks: string[] = [];
  for (let i = 0; i < entries.length; i += 100) {
    const chunk = entries.slice(i, i + 100);
    blocks.push(
      `${chunk.length} beginbfchar\n${chunk
        .map(([gid, uni]) => `<${gid.toString(16).padStart(4, "0")}> <${uni}>`)
        .join("\n")}\nendbfchar`,
    );
  }
  return [
    "/CIDInit /ProcSet findresource begin",
    "12 dict begin",
    "begincmap",
    "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
    "/CMapName /Adobe-Identity-UCS def",
    "/CMapType 2 def",
    "1 begincodespacerange",
    "<0000> <FFFF>",
    "endcodespacerange",
    ...blocks,
    "endcmap",
    "CMapName currentdict /CMap defineresource pop",
    "end",
    "end",
  ].join("\n");
}

/**
 * Subset embedder internals (pdf-lib): the subset renumbers glyphs, the
 * content stream carries subset CIDs, and glyphIdMap maps the original
 * fontkit glyph ids onto them.
 */
interface SubsetEmbedder {
  readonly glyphIdMap: Map<number, number> | undefined;
  readonly font: FontkitFont | undefined;
}

/**
 * Attaches the built CMaps to both font dicts (embedded lazily by pdf-lib).
 * PDF ToUnicode maps the codes used in the content stream — the subset CIDs
 * — back to Unicode, so entries are keyed through the embedder's glyphIdMap.
 */
function attachToUnicode(state: DrawState): void {
  const faces: [PDFFont, ReadonlySet<string>][] = [
    [state.font, state.drawnRegular],
    [state.bold, state.drawnBold],
  ];
  for (const [font, texts] of faces) {
    // `embedder` is private in pdf-lib's typings; the subset embedder exposes
    // the glyphIdMap and its own fontkit font, which this mapping depends on.
    const embedder = (font as unknown as { embedder: SubsetEmbedder }).embedder;
    const fontkitFont = embedder.font ?? state.fontkitRegular;
    const glyphIdMap = embedder.glyphIdMap;
    const cidToUnicode = new Map<number, string>();
    for (const text of texts) {
      for (const glyph of fontkitFont.layout(text).glyphs) {
        const cid = glyphIdMap !== undefined ? glyphIdMap.get(glyph.id) : glyph.id;
        if (cid === undefined || cid < 0 || glyph.codePoints.length === 0) continue;
        cidToUnicode.set(cid, glyph.codePoints.map(utf16beHex).join(""));
      }
    }
    const fontDict = state.doc.context.lookup(font.ref) as PDFDict;
    const cmap = state.doc.context.flateStream(toUnicodeCMap(cidToUnicode));
    fontDict.set(PDFName.of("ToUnicode"), state.doc.context.register(cmap));
  }
}

/**
 * Renders the document and returns the serialized PDF bytes.
 * Pure with respect to its input: same data → same bytes.
 */
export async function renderEstimatePdf(data: PdfEstimateData, fonts?: PdfFonts, logo?: Uint8Array): Promise<Uint8Array> {
  const fontBytes = fonts ?? (await loadDefaultFonts());
  const logoBytes = logo !== undefined ? logo : await loadDefaultLogo();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(t("doc.typeEstimate"));
  doc.setProducer("SmetaMaster");
  const font = await doc.embedFont(fontBytes.regular, { subset: true });
  const bold = await doc.embedFont(fontBytes.bold, { subset: true });
  const embeddedLogo = logoBytes === null ? null : await doc.embedPng(logoBytes);
  const fontkitRegular = fontkit.create(fontBytes.regular);
  const fontkitBold = fontkit.create(fontBytes.bold);

  const state: DrawState = {
    doc,
    page: undefined as unknown as PDFPage,
    font,
    bold,
    fontkitRegular,
    fontkitBold,
    drawnRegular: new Set(),
    drawnBold: new Set(),
    y: 0,
    draft: data.draft,
    pages: [],
    logo: embeddedLogo,
    projectName: data.project.name,
  };
  newPage(state);

  // Header block (v7 stage D): navy title, app logo top-right, gold rule
  // under the block. Same line flow as before — the pagination is unchanged.
  drawLogoMark(state, state.page, PAGE_W - MARGIN - 32, PAGE_H - MARGIN - 8, 32);
  draw(state, t("doc.typeEstimate"), { size: 20, bold: true, color: navy });
  state.y -= 18;

  const headerLines: [string | null, boolean][] = [
    [data.contractor.name, data.contractor.name !== ""],
    [data.contractor.phone, data.contractor.phone !== ""],
    [data.contractor.email, data.contractor.email !== ""],
    [data.project.name, true],
    [`${t("projects.client")}: ${data.project.clientName}`, data.project.clientName !== null],
    [data.project.address, data.project.address !== null],
  ];
  for (const [text, show] of headerLines) {
    if (!show || text === null) continue;
    draw(state, text, { size: 10, color: muted });
    state.y -= LINE;
  }
  draw(state, data.documentDate, { size: 10, color: muted });
  state.y -= 10;
  // Gold accent closing the header block (drawn, consumes no line height).
  state.page.drawLine({
    start: { x: MARGIN, y: state.y + 2 },
    end: { x: PAGE_W - MARGIN, y: state.y + 2 },
    thickness: 1.5,
    color: gold,
  });

  // Rooms → works → grouped lines (F-08).
  for (const room of data.rooms) {
    need(state, LINE * 3);
    draw(state, room.roomName, { size: 13, bold: true, color: navy });
    state.y -= LINE + 2;

    for (const work of room.works) {
      need(state, LINE * 3);
      draw(state, work.title, { size: 11, bold: true });
      state.y -= LINE;
      drawTableHeader(state, [
        { text: t("doc.itemName"), width: COLUMNS.label },
        { text: t("doc.quantity"), width: COLUMNS.qty, align: "right" },
        { text: t("pdf.unitColumn"), width: COLUMNS.unit },
        { text: t("doc.price"), width: COLUMNS.price, align: "right" },
        { text: t("doc.amount"), width: COLUMNS.amount, align: "right" },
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
        draw(state, t("pdf.groupTotal", { name: group.title }), { size: 9, bold: true, x: MARGIN + COLUMNS.label + COLUMNS.qty + COLUMNS.unit, width: COLUMNS.price + COLUMNS.amount, align: "left" });
        draw(state, fmtMoney(data, group.totalMinor), { size: 9, bold: true, x: MARGIN + COLUMNS.label + COLUMNS.qty + COLUMNS.unit + COLUMNS.price, width: COLUMNS.amount, align: "right" });
        state.y -= LINE;
      }
      need(state, LINE);
      draw(state, t("pdf.workTotal", { name: work.title }), { size: 10, bold: true });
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
  drawTotalRow(state, t("doc.subtotal"), fmtMoney(data, data.subtotalMinor), false);
  if (data.markupMinor !== 0n) drawTotalRow(state, t("result.markup"), fmtMoney(data, data.markupMinor), false);
  if (data.discountMinor !== 0n) drawTotalRow(state, t("result.discount"), `-${fmtMoney(data, data.discountMinor)}`, false);

  // Tax (§6.2): the localized name; the total adds tax only for EXCLUSIVE.
  if (data.taxMode !== "NONE" && data.docNetMinor !== null) {
    drawTotalRow(state, t("pdf.totalBeforeTax"), fmtMoney(data, data.docNetMinor), false);
    drawTotalRow(
      state,
      data.taxIncluded
        ? `${data.taxLabel} (${data.currency}, ${t("doc.taxInclusiveSuffix")})`
        : data.taxLabel,
      data.taxMinor === null ? "—" : fmtMoney(data, data.taxMinor),
      false,
    );
    if (data.taxMinor === null) {
      drawTotalRow(state, t("tax.incomplete"), "—", true);
      need(state, LINE);
    }
  }

  if (data.totalMinor === null) {
    drawTotalRow(state, t("result.knownPart"), fmtMoney(data, data.knownPartMinor), true);
    drawTotalRow(state, t("estimate.unevaluated", { count: data.unevaluatedLines }), "—", true);
  } else {
    drawTotalRow(state, t("doc.totalRow"), fmtMoney(data, data.totalMinor), true);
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

  // Page numbers after pagination is known. The footer carries the date on
  // the left and the page label on the right, over a gold hairline.
  state.pages.forEach((page, i) => {
    const label = t("doc.pageOf", { page: i + 1, pages: state.pages.length });
    const footer = `SmetaMaster · ${data.documentDate}`;
    state.drawnRegular.add(label);
    state.drawnRegular.add(footer);
    page.drawLine({
      start: { x: MARGIN, y: 50 },
      end: { x: PAGE_W - MARGIN, y: 50 },
      thickness: 0.75,
      color: goldStrong,
    });
    page.drawText(footer, {
      x: MARGIN,
      y: 36,
      size: 8,
      font,
      color: muted,
    });
    page.drawText(label, {
      x: PAGE_W - MARGIN - font.widthOfTextAtSize(label, 8),
      y: 36,
      size: 8,
      font,
      color: muted,
    });
  });

  // pdf-lib embeds custom fonts lazily: flush materializes the font dicts so
  // the ToUnicode CMaps can be attached before the single serializing save.
  // useObjectStreams: false keeps every object plain — font dicts (and the
  // attached CMaps) stay readable by any processor and by the text-layer test.
  await doc.flush();
  attachToUnicode(state);
  return doc.save({ useObjectStreams: false });
}

function drawTotalRow(state: DrawState, label: string, value: string, strong: boolean): void {
  need(state, LINE);
  draw(state, label, { size: strong ? 11 : 9.5, bold: strong });
  draw(state, value, { size: strong ? 11 : 9.5, bold: strong, x: MARGIN + CONTENT_W - COLUMNS.amount, width: COLUMNS.amount, align: "right" });
  state.y -= LINE - (strong ? 0 : 2);
}

function drawDraftBanner(state: DrawState): void {
  draw(state, t("pdf.draft"), { size: 11, bold: true, color: draftRed });
  state.y -= LINE + 4;
}
