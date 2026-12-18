/**
 * Pure PDF data builder (F-08, §9.2 OUT-01). Turns the same structures the
 * screen renders — effective lines plus the core summary — into a
 * render-ready document. No pdf-lib here, no I/O: the builder is what the
 * identity test compares against the core computation, so the PDF can never
 * hold different numbers than the screen.
 *
 * Draft rule (§9.2, N-04): a document is a draft while it carries
 * unconfirmed warnings, unevaluated lines (unknown price ≠ 0) or core
 * errors; an unknown price renders as "—" and never as zero.
 */

import { enUS, t, type MessageKey } from "../i18n";
import {
  type CalcError,
  type EstimateGroupId,
  type EstimateSummary,
} from "../core/calc";
import type { EffectiveLine } from "../app/model/workflow";
import type { MinorUnit } from "../core/money";
import type { TaxMode } from "../core/tax";
import type { CurrencyCode, FormatLocale } from "../data/regions";

export interface PdfWorkInput {
  /** Display title, e.g. "Plastering — Room 1". */
  readonly title: string;
  readonly effective: readonly EffectiveLine[];
  readonly summary: EstimateSummary;
  /** Unconfirmed warnings; any warning makes the document a draft. */
  readonly warnings: readonly CalcError[];
  readonly errors: readonly CalcError[];
}

export interface PdfContractor {
  readonly name: string;
  readonly phone: string;
  readonly email: string;
}

export interface PdfProjectInfo {
  readonly name: string;
  readonly address: string | null;
  readonly clientName: string | null;
}

export interface PdfLineRow {
  readonly label: string;
  /** Resolved display quantity with unit; "—" when the line has none (N-04). */
  readonly qty: string;
  readonly unit: string;
  readonly unitPrice: string;
  /** Resolved display amount; "—" when the price is unknown (N-04). */
  readonly amount: string;
  /** True for a line the user manually fixed (F-11 mark, TZ §9.2). */
  readonly edited: boolean;
}

export interface PdfGroupBlock {
  readonly groupId: EstimateGroupId;
  readonly title: string;
  readonly rows: readonly PdfLineRow[];
  /** Group total over priced lines; lines without prices stay "—". */
  readonly totalMinor: MinorUnit;
  readonly unpricedLines: number;
}

export interface PdfWorkBlock {
  readonly title: string;
  readonly groups: readonly PdfGroupBlock[];
  /** docNet, or the known part when lines lack prices (N-04). */
  readonly totalMinor: MinorUnit;
  readonly warnings: readonly string[];
  readonly errors: readonly string[];
}

export interface PdfRoomBlock {
  readonly roomName: string;
  readonly works: readonly PdfWorkBlock[];
}

export interface PdfEstimateData {
  /** Regional snapshot carried into the document (F-14). */
  readonly currency: CurrencyCode;
  readonly formatLocale: FormatLocale;
  /** Localized tax name, e.g. "Sales tax" / "VAT" (§6.2). */
  readonly taxLabel: string;
  readonly documentDate: string;
  readonly contractor: PdfContractor;
  readonly project: PdfProjectInfo;
  readonly rooms: readonly PdfRoomBlock[];
  /** Document-level group totals summed across all works (F-08). */
  readonly groupTotals: readonly { readonly groupId: EstimateGroupId; readonly title: string; readonly totalMinor: MinorUnit }[];
  readonly subtotalMinor: MinorUnit;
  readonly markupMinor: MinorUnit;
  readonly discountMinor: MinorUnit;
  /** Document tax (§6.2); null when the mode is active without a rate. */
  readonly taxMinor: MinorUnit | null;
  readonly taxMode: TaxMode;
  /** True for INCLUSIVE: the tax sits inside the docNet total. */
  readonly taxIncluded: boolean;
  /** docNet of the whole document; null while lines lack prices (N-04). */
  readonly docNetMinor: MinorUnit | null;
  /** Final total (docNet + tax for EXCLUSIVE); null while incomplete. */
  readonly totalMinor: MinorUnit | null;
  readonly knownPartMinor: MinorUnit;
  readonly unevaluatedLines: number;
  readonly draft: boolean;
  readonly draftReasons: readonly string[];
}

export interface PdfLabeler {
  /** i18n key or user text → display string. */
  readonly line: (labelKey: string) => string;
  readonly group: (groupId: EstimateGroupId) => string;
  /** A rendered line ("12.50 sq ft"); the dash renders null as "—" (N-04). */
  readonly qty: (line: EffectiveLine) => string;
  readonly price: (line: EffectiveLine) => string;
  readonly amount: (line: EffectiveLine) => string;
  /** Money in the project's currency/locale snapshot (F-14). */
  readonly money: (value: MinorUnit | null) => string;
}

export interface BuildPdfDataInput {
  readonly documentDate: string;
  readonly contractor: PdfContractor;
  readonly project: PdfProjectInfo;
  /** Rooms in display order; each carries its works' snapshot inputs. */
  readonly rooms: readonly { readonly roomName: string; readonly works: readonly PdfWorkInput[] }[];
  readonly labeler: PdfLabeler;
  /** Suffix marking manually edited lines (F-11), e.g. "(edited)". */
  readonly editedSuffix: string;
  /** Regional snapshot of the project: the document money format (F-14). */
  readonly currency: CurrencyCode;
  readonly formatLocale: FormatLocale;
  /** Localized tax name (§6.2: PDF/UI show the localized tax name). */
  readonly taxLabel: string;
  /**
   * True when the project estimate status is CONFIRMED (v2.3.4): the user
   * has completed the review checklist, so warnings were consciously
   * accepted and the document is no longer marked as a draft (§9.2).
   */
  readonly estimateConfirmed?: boolean;
}

function groupLines(lines: readonly EffectiveLine[], order: readonly EstimateGroupId[]): Map<EstimateGroupId, EffectiveLine[]> {
  const map = new Map<EstimateGroupId, EffectiveLine[]>(order.map((id) => [id, []]));
  for (const line of lines) {
    map.get(line.groupId)?.push(line);
  }
  return map;
}

/**
 * Warning text for the document: the localized warning string when the code
 * has an i18n key, otherwise the raw core message (§9.2, N-04: reasons are
 * printed, never hidden).
 */
function warningText(w: CalcError): string {
  const key = `warning.${w.code}` as MessageKey;
  return key in enUS ? t(key) : w.message;
}

export function buildEstimatePdfData(input: BuildPdfDataInput): PdfEstimateData {
  const groupOrder: EstimateGroupId[] = ["MATERIALS", "EQUIPMENT", "LABOR", "DELIVERY", "LIFTING", "OTHER"];

  const groupTotals = new Map<EstimateGroupId, MinorUnit>(groupOrder.map((id) => [id, 0n]));
  let subtotal = 0n;
  let markup = 0n;
  let discount = 0n;
  let knownPart = 0n;
  let unevaluated = 0n;
  let docNetMinor: MinorUnit | null = 0n;
  let totalMinor: MinorUnit | null = 0n;
  let taxMinor: MinorUnit | null = 0n;
  let taxMode: TaxMode = "NONE";
  let taxIncluded = false;

  const rooms = input.rooms.map(({ roomName, works }) => ({
    roomName,
    works: works.map((work) => {
      const byGroup = groupLines(work.effective, groupOrder);
      const groups: PdfGroupBlock[] = groupOrder
        .map((groupId) => {
          const lines = byGroup.get(groupId) ?? [];
          const summaryGroup = work.summary.groups.find((g) => g.groupId === groupId);
          return {
            groupId,
            title: input.labeler.group(groupId),
            rows: lines.map((line) => ({
              label: input.labeler.line(line.labelKey) + (line.source === "edited" ? ` ${input.editedSuffix}` : ""),
              qty: input.labeler.qty(line),
              unit: line.unit,
              unitPrice: input.labeler.price(line),
              amount: input.labeler.amount(line),
              edited: line.source === "edited",
            })),
            totalMinor: summaryGroup?.totalMinor ?? 0n,
            unpricedLines: summaryGroup?.unpricedLines ?? 0,
          };
        })
        .filter((group) => group.rows.length > 0);

      for (const group of groups) groupTotals.set(group.groupId, (groupTotals.get(group.groupId) ?? 0n) + group.totalMinor);
      subtotal += work.summary.subtotalMinor;
      markup += work.summary.upliftTotalMinor;
      discount += work.summary.discountTotalMinor;
      knownPart += work.summary.knownPartMinor;
      unevaluated += BigInt(work.summary.unevaluatedLines);
      // Tax fields come from the project snapshot (§6.2); old snapshots
      // without them are normalized in parseSnapshot to taxMode NONE.
      taxMode = work.summary.taxMode;
      taxIncluded = work.summary.taxIncluded;
      taxMinor = taxMinor === null || work.summary.taxTotalMinor === null ? null : taxMinor + work.summary.taxTotalMinor;
      docNetMinor = docNetMinor === null || work.summary.docNetMinor === null ? null : docNetMinor + work.summary.docNetMinor;
      totalMinor = totalMinor === null || work.summary.totalMinor === null ? null : totalMinor + work.summary.totalMinor;

      return {
        title: work.title,
        groups,
        totalMinor: work.summary.totalMinor ?? work.summary.docNetMinor ?? work.summary.knownPartMinor,
        warnings: work.warnings.map((w) => w.message),
        errors: work.errors.map((e) => e.message),
      };
    }),
  }));

  const documentUnevaluated = Number(unevaluated);
  const draftReasons = [
    ...input.rooms.flatMap(({ works }) =>
      works.flatMap((work) => [
        ...work.errors.map((e) => t("pdf.draftReasonError", { message: e.message })),
        ...work.warnings.map((w) => t("pdf.draftReasonWarning", { message: warningText(w) })),
      ]),
    ),
  ];
  if (documentUnevaluated > 0) draftReasons.push(t("pdf.draftReasonUnevaluated", { count: documentUnevaluated }));

  return {
    currency: input.currency,
    formatLocale: input.formatLocale,
    taxLabel: input.taxLabel,
    documentDate: input.documentDate,
    contractor: input.contractor,
    project: input.project,
    rooms,
    groupTotals: groupOrder
      .filter((id) => (groupTotals.get(id) ?? 0n) !== 0n)
      .map((groupId) => ({ groupId, title: input.labeler.group(groupId), totalMinor: groupTotals.get(groupId) ?? 0n })),
    subtotalMinor: subtotal,
    markupMinor: markup,
    discountMinor: discount,
    taxMinor: documentUnevaluated > 0 ? null : taxMinor,
    taxMode,
    taxIncluded,
    docNetMinor: documentUnevaluated > 0 ? null : docNetMinor,
    totalMinor: documentUnevaluated > 0 ? null : totalMinor,
    knownPartMinor: knownPart,
    unevaluatedLines: documentUnevaluated,
    // A confirmed estimate has completed the review (§9.2): its warnings are
    // accepted, so the Draft mark is lifted even when reasons remain.
    draft: input.estimateConfirmed === true ? false : draftReasons.length > 0,
    draftReasons,
  };
}
