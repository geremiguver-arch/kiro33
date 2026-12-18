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
  importBackupAdditive,
  MAX_BACKUP_FILE_BYTES,
  parseBackupJson,
  previewBackup,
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

  it("rejects a file above the size limit with FILE_TOO_LARGE before parsing", () => {
    const json = " ".repeat(MAX_BACKUP_FILE_BYTES + 1);
    try {
      parseBackupJson(json);
      expect.unreachable("parseBackupJson should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(BackupError);
      expect((error as BackupError).code).toBe("FILE_TOO_LARGE");
    }
  });

  it("rejects a backup written under a newer database schema with DB_TOO_NEW", () => {
    const json = JSON.stringify({
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: "2026-12-18",
      dbRev: 999,
      data: { projects: [], rooms: [], works: [], priceList: [], settings: [] },
    });
    try {
      parseBackupJson(json);
      expect.unreachable("parseBackupJson should have thrown");
    } catch (error) {
      expect(error).toBeInstanceOf(BackupError);
      expect((error as BackupError).code).toBe("DB_TOO_NEW");
      expect((error as BackupError).message).toContain("update the app");
    }
  });

  it("exports dbRev and accepts a current-schema backup", async () => {
    await seed();
    const backup = await exportBackup();
    expect(backup.dbRev).toBe(db.verno);
    expect(parseBackupJson(backupToJson(backup)).data).toEqual(backup.data);
  });
});

describe("backup preview", () => {
  it("reports counts and a valid integrity result for a fresh export", async () => {
    await seed();
    const preview = previewBackup(await exportBackup());
    expect(preview.projectCount).toBe(1);
    expect(preview.roomCount).toBe(1);
    expect(preview.workCount).toBe(1);
    expect(preview.integrityValid).toBe(true);
  });

  it("flags orphan rooms, orphan works and duplicate ids", () => {
    const backup = parseBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        exportedAt: "2026-12-18",
        data: {
          projects: [{ uuid: "p1" }],
          rooms: [
            { uuid: "r1", projectUuid: "missing-project" },
            { uuid: "r1", projectUuid: "p1" },
          ],
          works: [{ uuid: "w1", roomUuids: ["missing-room"] }],
          priceList: [],
          settings: [],
        },
      }),
    );
    const preview = previewBackup(backup);
    expect(preview.integrityValid).toBe(false);
    const kinds = preview.issues.map((issue) => issue.kind);
    expect(kinds).toContain("ORPHAN_ROOM");
    expect(kinds).toContain("ORPHAN_WORK");
    expect(kinds).toContain("DUPLICATE_ID");
  });
});

describe("add-copies import", () => {
  it("adds copies with new ids and remapped links, leaving the originals untouched", async () => {
    await seed();
    const before = await exportBackup();
    const original = (await db.projects.toArray())[0]!;
    const originalRoom = (await db.rooms.toArray())[0]!;
    const originalWork = (await db.works.toArray())[0]!;

    const result = await importBackupAdditive(parseBackupJson(backupToJson(before)));

    expect(result).toEqual({ projectCount: 1, roomCount: 1, workCount: 1 });
    const projects = await db.projects.toArray();
    const rooms = await db.rooms.toArray();
    const works = await db.works.toArray();
    expect(projects).toHaveLength(2);
    expect(rooms).toHaveLength(2);
    expect(works).toHaveLength(2);

    const copy = projects.find((project) => project.uuid !== original.uuid)!;
    expect(copy.name).toBe(original.name);
    expect(copy.region).toBe(original.region);
    const copyRoom = rooms.find((room) => room.uuid !== originalRoom.uuid)!;
    expect(copyRoom.projectUuid).toBe(copy.uuid);
    expect(copyRoom.name).toBe(originalRoom.name);
    const copyWork = works.find((work) => work.uuid !== originalWork.uuid)!;
    expect(copyWork.projectUuid).toBe(copy.uuid);
    expect(copyWork.roomUuids).toEqual([copyRoom.uuid]);
    expect(copyWork.roomUuids).not.toContain(originalRoom.uuid);
    // Originals are untouched by the additive import.
    expect(projects.find((project) => project.uuid === original.uuid)).toEqual(original);
    expect(rooms.find((room) => room.uuid === originalRoom.uuid)).toEqual(originalRoom);
  });

  it("round-trips: export → replace → identical state, then export → add → originals + linked copies", async () => {
    await seed();
    const json = backupToJson(await exportBackup());

    // Replace mode: trash the database first, the import must restore it exactly.
    await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear()]);
    await importBackup(parseBackupJson(json));
    expect((await exportBackup()).data).toEqual(parseBackupJson(json).data);

    // Add mode: a fresh import adds linked copies alongside the restored originals.
    await importBackupAdditive(parseBackupJson(json));
    const projects = await db.projects.toArray();
    const rooms = await db.rooms.toArray();
    const works = await db.works.toArray();
    expect(projects).toHaveLength(2);
    const copy = projects.find((project) => project.uuid !== parseBackupJson(json).data.projects[0]!.uuid)!;
    const copyRoom = rooms.find((room) => room.projectUuid === copy.uuid)!;
    expect(copyRoom).toBeDefined();
    const work = works.find((candidate) => candidate.projectUuid === copy.uuid)!;
    expect(work.roomUuids).toContain(copyRoom.uuid);
  });

  it("refuses a file with broken references instead of creating dangling copies", async () => {
    await seed();
    const backup = parseBackupJson(
      JSON.stringify({
        schemaVersion: 1,
        exportedAt: "2026-12-18",
        data: {
          projects: [{ uuid: "p1" }],
          rooms: [{ uuid: "r1", projectUuid: "missing-project" }],
          works: [],
          priceList: [],
          settings: [],
        },
      }),
    );
    await expect(importBackupAdditive(backup)).rejects.toMatchObject({ code: "INVALID_REFERENCES" });
    expect(await db.projects.toArray()).toHaveLength(1);
  });

  it("leaves prices and settings untouched", async () => {
    await seed();
    await loadPriceMap();
    const before = {
      priceList: await db.priceList.toArray(),
      settings: await db.settings.toArray(),
    };
    await importBackupAdditive(parseBackupJson(backupToJson(await exportBackup())));
    expect(await db.priceList.toArray()).toEqual(before.priceList);
    expect(await db.settings.toArray()).toEqual(before.settings);
  });
});
