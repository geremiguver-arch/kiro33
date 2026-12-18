/**
 * Assembles PDF inputs from stored records (F-08). The PDF path never
 * recomputes when a saved snapshot exists: it renders the exact structures
 * the screen showed (parseSnapshot output) — the same numbers, no drift.
 */

import { enUS, t, GROUP_LABEL_KEYS, type MessageKey } from "../i18n";
import {
  estimateFromRecords,
  formatMinor,
  minorFromExactQty,
  projectTaxSpec,
  qtyDisplayNoUnit,
  type PriceMap,
} from "../app/model/workflow";
import type { EffectiveLine } from "../app/model/workflow";
import { formatProjectMoney } from "../app/model/format";
import { parseSnapshot } from "../app/model/snapshot";
import type { MinorUnit } from "../core/money";
import type { ProjectRecord, RoomRecord, WorkRecord } from "../data/db";
import type { TaxSpec } from "../core/tax";
import type { PdfLabeler, PdfWorkInput } from "./estimatePdfData";

export const PDF_LABELER: PdfLabeler = {
  line: (labelKey) => (labelKey in enUS ? t(labelKey as MessageKey) : labelKey),
  group: (groupId) => t(GROUP_LABEL_KEYS[groupId]),
  qty: (line) => qtyDisplayNoUnit(line),
  price: (line) => (line.unitPriceExact !== null ? formatMinor(minorFromExactQty(line.unitPriceExact)) : "—"),
  amount: (line) => (line.amountMinor !== null ? formatMinor(line.amountMinor) : "—"),
  money: (value) => formatMinor(value),
};

/**
 * Labeler over a project's regional snapshot: line prices/amounts render in
 * the project currency and locale (F-14), not the US default.
 */
export function projectLabeler(project: ProjectRecord): PdfLabeler {
  const money = (value: MinorUnit | null): string =>
    formatProjectMoney(value, project.currency, project.formatLocale);
  return {
    line: PDF_LABELER.line,
    group: PDF_LABELER.group,
    qty: PDF_LABELER.qty,
    price: (line) => (line.unitPriceExact !== null ? money(minorFromExactQty(line.unitPriceExact)) : "—"),
    amount: (line) => (line.amountMinor !== null ? money(line.amountMinor) : "—"),
    money,
  };
}

function workTitle(kind: "PL" | "TI" | "PA", roomName: string): string {
  const titleKey = kind === "PL" ? "work.plaster" : kind === "TI" ? "work.tile" : "work.paint";
  return `${t(titleKey)} — ${roomName}`;
}

/**
 * PDF input for one work. Uses the stored result snapshot (F-12) so the
 * document reproduces what the screen last confirmed; recomputes only when
 * no snapshot exists yet — with the project's tax snapshot.
 */
export function workPdfInput(
  room: RoomRecord,
  work: WorkRecord,
  prices: PriceMap,
  tax: TaxSpec | null = null,
): PdfWorkInput {
  const snapshot = work.resultJson !== null ? parseSnapshot(work.resultJson) : null;
  if (snapshot) {
    return {
      title: workTitle(work.calculator, room.name),
      effective: snapshot.effective as readonly EffectiveLine[],
      summary: snapshot.summary,
      warnings: snapshot.base.warnings,
      errors: snapshot.base.errors,
    };
  }
  const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices, tax ?? undefined);
  return {
    title: workTitle(work.calculator, room.name),
    effective: estimate.effective,
    summary: estimate.summary,
    warnings: estimate.base.warnings,
    errors: estimate.base.errors,
  };
}

/** All works of a project grouped by room in display order. */
export function projectPdfRooms(
  project: ProjectRecord,
  rooms: readonly RoomRecord[],
  works: readonly WorkRecord[],
  prices: PriceMap,
): { roomName: string; works: PdfWorkInput[] }[] {
  const tax = projectTaxSpec(project);
  return rooms.map((room) => ({
    roomName: room.name,
    works: works.filter((w) => w.roomUuids[0] === room.uuid).map((w) => workPdfInput(room, w, prices, tax)),
  }));
}

/** documentDate per the project's formatLocale snapshot (F-14). */
export function documentDateFor(project: ProjectRecord): string {
  return new Intl.DateTimeFormat(project.formatLocale, { dateStyle: "long" }).format(new Date());
}

/** smeta-YYYY-MM-DD-<short-id>.pdf — no contacts, no full address (§9.2). */
export function estimatePdfFilename(todayIso: string, projectId: string): string {
  const day = todayIso.slice(0, 10);
  return `smeta-${day}-${projectId.slice(0, 8)}.pdf`;
}
