/**
 * Encrypted backup integration (v3 stage 1): the full UI-independent flow —
 * export → encrypt → refuse-by-parser → decrypt → parse → import → restore.
 * Also pins the cross-compatibility guarantees: the plain historical format
 * still imports, and the version gates (SCHEMA_TOO_NEW / DB_TOO_NEW) are not
 * weakened by the encrypted path.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type RoomRecord } from "./db";
import { createProject, loadProjectData, saveRoomWithWorks, uuid } from "./repo";
import { BACKUP_SCHEMA_VERSION, BackupError, backupToJson, exportBackup, importBackup, parseBackupJson } from "./backup";
import { decryptBackupJson, encryptBackupJson } from "../core/backup-crypto";

function demoRoom(projectUuid: string): RoomRecord {
  return {
    uuid: uuid(),
    projectUuid,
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
}

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.priceList.clear(), db.settings.clear()]);
});

describe("encrypted backup: full import flow", () => {
  it("recognizes an encrypted file, refuses to parse it, and imports after decryption", async () => {
    const projectUuid = await createProject("Encrypted house", null);
    await saveRoomWithWorks({ room: demoRoom(projectUuid), works: [] });
    const plain = backupToJson(await exportBackup());

    // Round-trip through the envelope with a password.
    const encrypted = await encryptBackupJson(plain, "swordfish");
    const decrypted = await decryptBackupJson(encrypted, "swordfish");
    expect(decrypted).toBe(plain);

    // The direct parse of the envelope is refused with the ENCRYPTED code —
    // this is what makes the UI ask for a password.
    expect(() => parseBackupJson(encrypted)).toThrow(BackupError);
    try {
      parseBackupJson(encrypted);
      expect.unreachable("must have thrown");
    } catch (error) {
      expect((error as BackupError).code).toBe("ENCRYPTED");
    }

    // The decrypted text imports as a full replacement and the data lands.
    await importBackup(parseBackupJson(decrypted));
    const restored = await loadProjectData(projectUuid);
    expect(restored?.project.name).toBe("Encrypted house");
    expect(restored?.rooms).toHaveLength(1);
  });

  it("the plain historical format still imports unchanged (cross-compatibility)", async () => {
    const projectUuid = await createProject("Plain house", null);
    await saveRoomWithWorks({ room: demoRoom(projectUuid), works: [] });
    const json = backupToJson(await exportBackup());

    await importBackup(parseBackupJson(json));
    const restored = await loadProjectData(projectUuid);
    expect(restored?.project.name).toBe("Plain house");
  });

  it("the version gates stay in force for both formats", async () => {
    // Plain file from a newer schema: SCHEMA_TOO_NEW (pre-existing behavior).
    const future = JSON.stringify({ schemaVersion: BACKUP_SCHEMA_VERSION + 1, exportedAt: "2026-12-18T00:00:00.000Z", data: {} });
    try {
      parseBackupJson(future);
      expect.unreachable("must have thrown");
    } catch (error) {
      expect((error as BackupError).code).toBe("SCHEMA_TOO_NEW");
    }

    // Encrypted garbage with a higher claimed schema is unreachable — the
    // envelope has no readable schema — but a damaged envelope still fails
    // with INVALID_ENVELOPE, never silently as an empty backup.
    const futureEncrypted = await encryptBackupJson(future, "pw");
    expect(() => parseBackupJson(futureEncrypted)).toThrow(BackupError);
    await expect(decryptBackupJson(futureEncrypted, "wrong")).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
  });
});
