/**
 * PDF identity tests (F-08, §9.2): the numbers rendered into the PDF come
 * from the same snapshot structures the screen shows — serialized estimate →
 * PDF data → compared against the core calculation. Also covers the draft
 * marking (N-04, §9.2), the "(edited)" mark (F-11) and the N-04 dash for
 * unknown prices.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { DEFAULT_PLASTER_PARAMS, type PriceMap } from "../app/model/workflow";
import { estimateFromRecords, formatMinor } from "../app/model/workflow";
import { serializeSnapshot } from "../app/model/snapshot";
import type { OpeningGroupData, RoomRecord, WorkRecord } from "../data/db";
import { PDF_LABELER, workPdfInput } from "./estimatePdfInput";
import { buildEstimatePdfData, type BuildPdfDataInput } from "./estimatePdfData";
import { renderEstimatePdf, type PdfFonts } from "./render";

// The renderer embeds Noto Sans since stage 3; node tests load the same
// bundled faces from public/fonts instead of fetching them from the origin.
const TEST_FONTS: PdfFonts = {
  regular: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Regular.ttf", import.meta.url))),
  bold: new Uint8Array(readFileSync(new URL("../../public/fonts/NotoSans-Bold.ttf", import.meta.url))),
};

const PRICES: PriceMap = new Map([
  ["plaster-mix-bag", 2550],
  ["primer-pack", 3200],
  ["beacons", 450],
  ["mesh-roll", 2900],
]);

function usRoom(): RoomRecord {
  const doors: OpeningGroupData = { id: "d1", kind: "door", count: 1, widthIn: "36", heightIn: "80", wallId: null };
  const windows: OpeningGroupData = { id: "w1", kind: "window", count: 1, widthIn: "48", heightIn: "36", wallId: null };
  return {
    uuid: "room-1",
    projectUuid: "p1",
    rev: 0,
    name: "Room 1",
    order: 0,
    lengthFt: "12",
    widthFt: "10",
    heightFt: "8",
    panoramicWalls: [],
    openingGroups: [doors, windows],
    comment: null,
  };
}

function workRecord(
  room: RoomRecord,
  params: Record<string, unknown>,
  manualEdits: WorkRecord["manualEdits"] = [],
  prices: PriceMap = PRICES,
): WorkRecord {
  const estimate = estimateFromRecords(room, params, manualEdits, prices);
  return {
    uuid: "work-1",
    projectUuid: room.projectUuid,
    roomUuids: [room.uuid],
    rev: 0,
    calculator: "PL",
    params,
    manualEdits,
    resultJson: serializeSnapshot(estimate.base, estimate.effective, estimate.summary),
    order: 0,
  };
}

function buildData(rooms: { roomName: string; works: ReturnType<typeof workPdfInput>[] }[], estimateConfirmed?: boolean): ReturnType<typeof buildEstimatePdfData> {
  const input: BuildPdfDataInput = {
    documentDate: "December 18, 2026",
    contractor: { name: "Pro Finish LLC", phone: "", email: "pro@example.com" },
    project: { name: "Smith renovation", address: null, clientName: "J. Smith" },
    rooms,
    labeler: PDF_LABELER,
    editedSuffix: "(edited)",
    currency: "USD",
    formatLocale: "en-US",
    taxLabel: "Sales tax",
    ...(estimateConfirmed !== undefined ? { estimateConfirmed } : {}),
  };
  return buildEstimatePdfData(input);
}

describe("PDF data identity with the core (serialized snapshot path)", () => {
  it("renders exactly the summary the core computed for the screen", () => {
    const room = usRoom();
    const params = { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" };
    const work = workRecord(room, params);

    // The screen's numbers, recomputed the same way the screen does.
    const screenEstimate = estimateFromRecords(room, params, [], PRICES);
    // The PDF path: from the serialized snapshot inside the work record.
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);

    expect(data.subtotalMinor).toBe(screenEstimate.summary.subtotalMinor);
    expect(data.markupMinor).toBe(screenEstimate.summary.upliftTotalMinor);
    expect(data.discountMinor).toBe(screenEstimate.summary.discountTotalMinor);
    expect(data.totalMinor).toBe(screenEstimate.summary.docNetMinor);
    expect(data.knownPartMinor).toBe(screenEstimate.summary.knownPartMinor);
    for (const group of screenEstimate.summary.groups) {
      const pdfGroup = data.groupTotals.find((g) => g.groupId === group.groupId);
      expect(pdfGroup?.totalMinor ?? 0n).toBe(group.totalMinor);
    }
    // Group blocks appear in room order: materials and labor of one work.
    const workBlock = data.rooms[0]!.works[0]!;
    expect(workBlock.groups.map((g) => g.groupId)).toEqual(["MATERIALS", "LABOR"]);
    expect(workBlock.totalMinor).toBe(screenEstimate.summary.docNetMinor ?? screenEstimate.summary.knownPartMinor);
  });

  it("renders the key sums as formatted strings the PDF draws", () => {
    const room = usRoom();
    const work = workRecord(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" });
    const screenEstimate = estimateFromRecords(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" }, [], PRICES);
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);

    const drawn = [
      data.totalMinor !== null ? formatMinor(data.totalMinor) : formatMinor(data.knownPartMinor),
      ...data.rooms[0]!.works[0]!.groups.flatMap((g) => [
        formatMinor(g.totalMinor),
        ...g.rows.map((r) => r.amount),
      ]),
    ];
    // Every rendered amount is the exact display of its minor value.
    for (const group of data.rooms[0]!.works[0]!.groups) {
      for (const row of group.rows) {
        expect(row.amount).toMatch(/^\$[\d,]+\.\d\d$|^—$/);
      }
    }
    expect(drawn).toContain(formatMinor(screenEstimate.summary.subtotalMinor));
  });
});

describe("Draft marking (N-04, §9.2)", () => {
  it("is not a draft when the estimate is complete", () => {
    const room = usRoom();
    const work = workRecord(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" });
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);
    expect(data.draft).toBe(false);
    expect(data.totalMinor).not.toBeNull();
  });

  it("is a draft with a total of null while a price is unknown; the line shows a dash, not zero", () => {
    const room = usRoom();
    const noBagPrice: PriceMap = new Map(); // plaster-mix-bag unknown (N-04)
    const params = { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" };
    // The stored snapshot itself was computed with the unknown price.
    const work = workRecord(room, params, [], noBagPrice);
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);

    expect(data.draft).toBe(true);
    expect(data.draftReasons.join("\n")).toContain("unevaluated lines");
    expect(data.totalMinor).toBeNull();
    const materials = data.rooms[0]!.works[0]!.groups.find((g) => g.groupId === "MATERIALS")!;
    expect(materials.rows[0]!.amount).toBe("—");
    // The known part still carries the priced lines.
    expect(data.knownPartMinor).toBeGreaterThan(0n);
  });

  it("is a draft when a core warning is unconfirmed, and the reason is printed", () => {
    const room = usRoom();
    // thickness 0 on enabled plaster → THICKNESS_ZERO warning (N-04).
    const work = workRecord(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1", thicknessIn: "0" });
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);
    expect(data.draft).toBe(true);
    expect(data.draftReasons.join("\n")).toContain("warning:");
  });
});

describe("Manual edit mark (F-11)", () => {
  it("marks a manually fixed line as (edited) in the PDF rows", () => {
    const room = usRoom();
    const params = { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" };
    const edits: WorkRecord["manualEdits"] = [
      { kind: "fix", slotKey: "pl.labor", qty: null, unit: null, unitPriceMinor: 400 },
    ];
    const work = workRecord(room, params, edits);
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);
    const labor = data.rooms[0]!.works[0]!.groups.find((g) => g.groupId === "LABOR")!;
    expect(labor.rows[0]!.label).toContain("(edited)");
    // The edited price, not the catalog one, is what the row shows.
    const screenEstimate = estimateFromRecords(room, params, edits, PRICES);
    const editedLine = screenEstimate.effective.find((l) => l.slotKey === "pl.labor")!;
    expect(labor.rows[0]!.amount).toBe(formatMinor(editedLine.amountMinor));
  });
});

describe("Estimate confirmation (v2.3.4, §9.2)", () => {
  it("a confirmed estimate is no longer a draft even with unaccepted warnings", () => {
    const room = usRoom();
    // thickness 0 on enabled plaster → THICKNESS_ZERO warning.
    const work = workRecord(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1", thicknessIn: "0" });
    const unconfirmed = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);
    expect(unconfirmed.draft).toBe(true);

    const confirmed = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }], true);
    expect(confirmed.draft).toBe(false);
  });

  it("a confirmed estimate with unknown prices keeps the dash but lifts the draft mark", () => {
    const room = usRoom();
    const noBagPrice: PriceMap = new Map();
    const work = workRecord(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" }, [], noBagPrice);
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }], true);
    expect(data.draft).toBe(false);
    const materials = data.rooms[0]!.works[0]!.groups.find((g) => g.groupId === "MATERIALS")!;
    expect(materials.rows[0]!.amount).toBe("—");
  });
});

describe("PDF rendering (pdf-lib, US Letter)", () => {
  it("produces a parseable PDF whose page size is US Letter", async () => {
    const room = usRoom();
    const work = workRecord(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" });
    const data = buildData([{ roomName: room.name, works: [workPdfInput(room, work, PRICES)] }]);
    const bytes = await renderEstimatePdf(data, TEST_FONTS);

    expect(bytes.length).toBeGreaterThan(1000);
    const text = new TextDecoder("latin1").decode(bytes);
    expect(text.startsWith("%PDF-")).toBe(true);

    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes);
    const page = doc.getPage(0);
    expect(page.getWidth()).toBe(612);
    expect(page.getHeight()).toBe(792);
  });

  it("splits long estimates over multiple pages", async () => {
    const room = usRoom();
    const work = workRecord(room, { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" });
    // Repeat the room block until the content must paginate.
    const many = Array.from({ length: 30 }, (_, i) => ({
      roomName: `Room ${i}`,
      works: [workPdfInput(room, work, PRICES)],
    }));
    const data = buildData(many);
    const bytes = await renderEstimatePdf(data, TEST_FONTS);

    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });
});
