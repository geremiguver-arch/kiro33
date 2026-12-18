/**
 * Assembles PDF inputs from stored records (F-08). The PDF path never
 * recomputes when a saved snapshot exists: it renders the exact structures
 * the screen showed (parseSnapshot output) — the same numbers, no drift.
 */

import { enUS, t, GROUP_LABEL_KEYS, type MessageKey } from "../i18n/en-US";
import {
  estimateFromRecords,
  formatMinor,
  minorFromExactQty,
  qtyDisplayNoUnit,
  type PriceMap,
} from "../app/model/workflow";
import type { EffectiveLine } from "../app/model/workflow";
import { parseSnapshot } from "../app/model/snapshot";
import type { ProjectRecord, RoomRecord, WorkRecord } from "../data/db";
import type { PdfLabeler, PdfWorkInput } from "./estimatePdfData";

export const PDF_LABELER: PdfLabeler = {
  line: (labelKey) => (labelKey in enUS ? t(labelKey as MessageKey) : labelKey),
  group: (groupId) => t(GROUP_LABEL_KEYS[groupId]),
  qty: (line) => qtyDisplayNoUnit(line),
  price: (line) => (line.unitPriceExact !== null ? formatMinor(minorFromExactQty(line.unitPriceExact)) : "—"),
  amount: (line) => (line.amountMinor !== null ? formatMinor(line.amountMinor) : "—"),
};

function workTitle(kind: "PL" | "TI", roomName: string): string {
  return `${t(kind === "PL" ? "work.plaster" : "work.tile")} — ${roomName}`;
}

/**
 * PDF input for one work. Uses the stored result snapshot (F-12) so the
 * document reproduces what the screen last confirmed; recomputes only when
 * no snapshot exists yet.
 */
export function workPdfInput(room: RoomRecord, work: WorkRecord, prices: PriceMap): PdfWorkInput {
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
  const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices);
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
  rooms: readonly RoomRecord[],
  works: readonly WorkRecord[],
  prices: PriceMap,
): { roomName: string; works: PdfWorkInput[] }[] {
  return rooms.map((room) => ({
    roomName: room.name,
    works: works.filter((w) => w.roomUuids[0] === room.uuid).map((w) => workPdfInput(room, w, prices)),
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
