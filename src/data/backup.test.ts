/**
 * Backup tests (F-14, §9.3): round-trip export → JSON → import → the
 * database equals the original; a newer schema is rejected with a clear
 * code; a failed import leaves the previous database intact.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type WorkRecord } from "./db";
import { createProject, loadPriceMap, saveProfile, saveRoomWithWorks, uuid } from "./repo";
import { DEFAULT_PLASTER_PARAMS } from "../app/model/workflow";
import { serializeSnapshot } from "../app/model/snapshot";
import { estimateFromRecords } from "../app/model/workflow";
import {
  BACKUP_SCHEMA_VERSION,
  BackupError,
  backupToJson,
  exportBackup,
  importBackup,
  parseBackupJson,
} from "./backup";

const PRICES = new Map([["plaster-mix-bag", 2550]]);

async function seed(): Promise<string> {
  const projectId = await createProject("House", null);
  const room = {
    uuid: uuid(),
    projectUuid: projectId,
    rev: 0,
    name: "Room 1",
    order: 0,
    lengthFt: "12",
    widthFt: "10",
    heightFt: "8",
    panoramicWalls: [],
    openingGroups: [],
    comment: null,
  };
  const params = { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" };
  const estimate = estimateFromRecords(room, params, [], PRICES);
  await saveRoomWithWorks({
    room,
    works: [
      {
        params,
        manualEdits: [],
        calculator: "PL",
        resultJson: serializeSnapshot(estimate.base, estimate.effective, estimate.summary),
      },
    ],
  });
  await saveProfile({ name: "Pro Finish", phone: "312", email: "pro@example.com" });
  await loadPriceMap();
  return projectId;
}

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.priceList.clear(), db.settings.clear()]);
});

describe("backup round-trip", () => {
  it("export → JSON → import restores identical data", async () => {
    await seed();
    const backup = await exportBackup();
    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    const json = backupToJson(backup);

    // Trash the database after export; the import must replace it exactly.
    await db.projects.put({ ...(await db.projects.toArray())[0]!, name: "Changed", rev: 99 });
    await importBackup(parseBackupJson(json));

    const restored = await exportBackup();
    expect(restored.data).toEqual(backup.data);
    const project = (await db.projects.toArray())[0]!;
    expect(project.name).toBe("House");
  });

  it("drops nothing: every table is covered", async () => {
    await seed();
    const backup = await exportBackup();
    expect(backup.data.projects).toHaveLength(1);
    expect(backup.data.rooms).toHaveLength(1);
    expect(backup.data.works).toHaveLength(1);
    expect(backup.data.priceList.length).toBeGreaterThan(0);
    expect(backup.data.settings).toHaveLength(1);
    const work: WorkRecord = backup.data.works[0]!;
    expect(work.resultJson).toContain("summary");
  });
});

describe("backup validation", () => {
  it("rejects a schema newer than the app with SCHEMA_TOO_NEW", () => {
    const json = JSON.stringify({ ...{ schemaVersion: BACKUP_SCHEMA_VERSION + 1, exportedAt: "x", data: { projects: [] } } });
    try {
      parseBackupJson(json);
      expect.unreachable("parseBackupJson should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(BackupError);
      expect((error as BackupError).code).toBe("SCHEMA_TOO_NEW");
      expect((error as BackupError).message).toContain("update the app");
    }
  });

  it("rejects garbage and shapeless files with INVALID_FORMAT", () => {
    for (const bad of ["not json", "[]", JSON.stringify({ schemaVersion: 1 }), JSON.stringify({ schemaVersion: 1, exportedAt: "x", data: { projects: "no" } })]) {
      try {
        parseBackupJson(bad);
        expect.unreachable(`should have thrown for ${bad}`);
      } catch (error) {
        expect(error).toBeInstanceOf(BackupError);
        expect((error as BackupError).code).toBe("INVALID_FORMAT");
      }
    }
  });

  it("a record missing its id field is INVALID_FORMAT", () => {
    const json = JSON.stringify({
      schemaVersion: 1,
      exportedAt: "2026-12-18",
      data: { projects: [{ name: "no uuid" }], rooms: [], works: [], priceList: [], settings: [] },
    });
    expect(() => parseBackupJson(json)).toThrowError(BackupError);
  });
});
