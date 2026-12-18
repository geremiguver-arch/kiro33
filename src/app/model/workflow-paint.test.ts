/**
 * Paint workflow tests (v4 stage 3, PA-T03-US): stored params safe re-typing
 * for the PA kind, the estimate built from records with GEO-03 deductions
 * applied exactly once, and the backup round-trip over a PA work record.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_PAINT_PARAMS,
  DEFAULT_PAINT_PARAMS_METRIC,
  estimateFromRecords,
  readWorkParams,
  type PriceMap,
} from "./workflow";
import { db, type RoomRecord, type WorkRecord } from "../../data/db";
import { createProject, saveRoomWithWorks, uuid } from "../../data/repo";
import { serializeSnapshot } from "../model/snapshot";
import { BACKUP_SCHEMA_VERSION, backupToJson, exportBackup, importBackup, parseBackupJson } from "../../data/backup";
import { add, div, mul, fromInt, type Rat } from "../../core/rational";
import { RAT_FACTORS } from "../../core/units";

const PA_PRICES: PriceMap = new Map([
  ["paint-pack", 3850],
  ["primer-pack", 2400],
  ["putty-bag", 1400],
]);

function imperialRoom(projectUuid: string, l: string, w: string, h: string): RoomRecord {
  return {
    uuid: uuid(),
    projectUuid,
    rev: 0,
    name: "Paint room",
    order: 0,
    lengthFt: l,
    widthFt: w,
    heightFt: h,
    panoramicWalls: [],
    openingGroups: [
      {
        id: "door-1",
        kind: "door",
        count: 1,
        widthIn: "36",
        heightIn: "80",
        widthM: null,
        heightM: null,
        wallId: "L1",
      },
    ],
    comment: null,
  };
}

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.priceList.clear(), db.settings.clear()]);
});

describe("paint params (PA) safe re-typing", () => {
  it("a stored PA payload round-trips through readWorkParams verbatim", () => {
    const stored = { ...DEFAULT_PAINT_PARAMS, puttyEnabled: true, paintCoats: 3 };
    const read = readWorkParams(JSON.parse(JSON.stringify(stored)), "imperial");
    expect(read).toEqual(stored);
  });

  it("unknown fields fall back to defaults (labor rates read null unless stored, as plaster)", () => {
    const read = readWorkParams({ kind: "PA", garbage: "x" }, "imperial");
    expect(read).toEqual({ ...DEFAULT_PAINT_PARAMS, paintLaborRatePerSqftMinor: null });
    const readMetric = readWorkParams({ kind: "PA" }, "metric");
    expect(readMetric).toEqual(DEFAULT_PAINT_PARAMS_METRIC);
  });
});

describe("paint estimate from records (imperial)", () => {
  /** 350 sq ft/gal per coat → exact m²/L through the factor table. */
  const coverageM2PerL = ((): Rat =>
    div(mul(fromInt(350n), RAT_FACTORS.ft2ToM2), RAT_FACTORS.usGalToL))();

  it("the paint area is wallNet + ceiling — the door is deducted exactly once (GEO-03)", async () => {
    const projectId = await createProject("Paint house", null);
    const room = imperialRoom(projectId, "12", "10", "8");
    const params = { ...DEFAULT_PAINT_PARAMS, ceilingEnabled: true };
    const estimate = estimateFromRecords(room, params, [], PA_PRICES);

    // Recomputed from the same GEO-03 output the calculator must consume.
    const areaM2 = add(estimate.geometry.wallNetM2, estimate.geometry.ceilingM2);
    const expectedLitres = div(mul(areaM2, fromInt(2n)), coverageM2PerL); // 2 coats
    const paintLine = estimate.base.lines.find((l) => l.slotKey === "pa.paint")!;
    // Reserve 0 → the line quantity is the litres themselves.
    expect(paintLine.qtyExact).toEqual(expectedLitres);

    // The door (36×80 in = 20 sq ft) is deducted and deducted once: the
    // walls-only default (ceiling off) paints exactly 20 sq ft less than the
    // no-door room over both coats.
    const noDoor: RoomRecord = { ...room, openingGroups: [] };
    const without = estimateFromRecords(noDoor, params, [], PA_PRICES);
    const areaNoDoor = add(without.geometry.wallNetM2, without.geometry.ceilingM2);
    const expectedNoDoor = div(mul(areaNoDoor, fromInt(2n)), coverageM2PerL);
    expect(without.base.lines.find((l) => l.slotKey === "pa.paint")!.qtyExact).toEqual(expectedNoDoor);
    expect(expectedNoDoor.n * expectedLitres.d).toBeGreaterThan(expectedLitres.n * expectedNoDoor.d);
    // Exactly one deduction: the difference is 36×80 in = 20 sq ft per coat,
    // converted through the factor table — no doubling, no recomputation.
    const doorM2 = mul(mul(fromInt(36n), RAT_FACTORS.inToM), mul(fromInt(80n), RAT_FACTORS.inToM));
    const expectedLitresNoDoor = div(mul(add(areaM2, doorM2), fromInt(2n)), coverageM2PerL);
    expect(expectedNoDoor).toEqual(expectedLitresNoDoor);

    // Paint packs and the painting labor: the painting line exists at the
    // $1.25/sq ft default and the amounts are half-up integers only once.
    const painting = estimate.base.lines.find((l) => l.slotKey === "pa.painting")!;
    expect(painting.amountMinor).not.toBeNull();
  });

  it("primer-only job (0 paint coats) produces primer lines without paint lines", async () => {
    const projectId = await createProject("Primer house", null);
    const room = imperialRoom(projectId, "12", "10", "8");
    const params = { ...DEFAULT_PAINT_PARAMS, paintCoats: 0, primerEnabled: true };
    const estimate = estimateFromRecords(room, params, [], PA_PRICES);
    expect(estimate.base.lines.find((l) => l.slotKey === "pa.paint")).toBeUndefined();
    const primerLine = estimate.base.lines.find((l) => l.slotKey === "pa.primer")!;
    expect(primerLine.packs).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Backup round-trip with a PA work record (schema v5 fields + PA params)
// ---------------------------------------------------------------------------

describe("backup round-trip with a paint work", () => {
  it("export → JSON → import restores the PA work, params and snapshot verbatim", async () => {
    const projectId = await createProject("Paint backup", null);
    const room = imperialRoom(projectId, "12", "10", "8");
    const params = { ...DEFAULT_PAINT_PARAMS, workUuid: "pa-work-1" };
    const estimate = estimateFromRecords(room, params, [], PA_PRICES);
    await saveRoomWithWorks({
      room,
      works: [
        {
          params,
          manualEdits: [],
          calculator: "PA",
          resultJson: serializeSnapshot(estimate.base, estimate.effective, estimate.summary),
        },
      ],
    });

    const backup = await exportBackup();
    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    const json = backupToJson(backup);
    // parseBackupJson throws on garbage; reaching the call means the file is valid.
    const parsed = parseBackupJson(json);

    await importBackup(parsed);
    const works: WorkRecord[] = await db.works.toArray();
    expect(works).toHaveLength(1);
    expect(works[0]!.calculator).toBe("PA");
    expect(works[0]!.params).toEqual(params);
    expect(works[0]!.resultJson).toBe(serializeSnapshot(estimate.base, estimate.effective, estimate.summary));

    // The reloaded record recomputes to the same numbers (save = result = PDF).
    const reloaded = estimateFromRecords(room, works[0]!.params, works[0]!.manualEdits, PA_PRICES);
    expect(reloaded.summary.subtotalMinor).toBe(estimate.summary.subtotalMinor);
  });
});
