/**
 * Backup export/import (F-14, §9.3): a single JSON file with every project,
 * room, work, price-list and settings record plus a schemaVersion. Import
 * rejects a file written by a newer schema with a clear message, validates
 * the shape, and restores in one Dexie transaction after the user confirms
 * the overwrite — a failed import leaves the old database untouched.
 */

import { db, type PriceItemRecord, type ProjectRecord, type RoomRecord, type SettingsRecord, type WorkRecord } from "./db";

export const BACKUP_SCHEMA_VERSION = 1;

export interface BackupData {
  readonly projects: ProjectRecord[];
  readonly rooms: RoomRecord[];
  readonly works: WorkRecord[];
  readonly priceList: PriceItemRecord[];
  readonly settings: SettingsRecord[];
}

export interface BackupFile {
  readonly schemaVersion: number;
  readonly exportedAt: string;
  readonly data: BackupData;
}

export type BackupErrorCode = "SCHEMA_TOO_NEW" | "INVALID_FORMAT";

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "BackupError";
  }
}

/** Reads every table; the wire form is pure JSON (no bigint in Dexie records). */
export async function exportBackup(): Promise<BackupFile> {
  const [projects, rooms, works, priceList, settings] = await Promise.all([
    db.projects.toArray(),
    db.rooms.toArray(),
    db.works.toArray(),
    db.priceList.toArray(),
    db.settings.toArray(),
  ]);
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: { projects, rooms, works, priceList, settings },
  };
}

export function backupToJson(backup: BackupFile): string {
  return JSON.stringify(backup, null, 2);
}

export function backupBytes(backup: BackupFile): Uint8Array {
  return new TextEncoder().encode(backupToJson(backup));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireArray(value: unknown, field: string, idField: string): Record<string, unknown>[] {
  if (!Array.isArray(value)) throw new BackupError("INVALID_FORMAT", `backup field "${field}" must be an array`);
  return value.map((item, i) => {
    if (!isRecord(item) || typeof item[idField] !== "string") {
      throw new BackupError("INVALID_FORMAT", `backup field "${field}[${i}]" is missing "${idField}"`);
    }
    return item;
  });
}

/** Parses and validates a backup JSON string (version gate + shape check). */
export function parseBackupJson(json: string): BackupFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new BackupError("INVALID_FORMAT", "backup file is not valid JSON");
  }
  if (!isRecord(parsed)) throw new BackupError("INVALID_FORMAT", "backup root must be an object");

  const schemaVersion = parsed["schemaVersion"];
  if (typeof schemaVersion !== "number" || !Number.isInteger(schemaVersion) || schemaVersion < 1) {
    throw new BackupError("INVALID_FORMAT", "backup is missing a valid schemaVersion");
  }
  if (schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new BackupError(
      "SCHEMA_TOO_NEW",
      `backup schema ${schemaVersion} is newer than this app supports (${BACKUP_SCHEMA_VERSION}); update the app first`,
    );
  }
  const data = parsed["data"];
  if (!isRecord(data)) throw new BackupError("INVALID_FORMAT", "backup is missing its data object");
  if (typeof parsed["exportedAt"] !== "string") throw new BackupError("INVALID_FORMAT", "backup is missing exportedAt");

  return {
    schemaVersion,
    exportedAt: parsed["exportedAt"],
    data: {
      projects: requireArray(data["projects"], "projects", "uuid") as unknown as ProjectRecord[],
      rooms: requireArray(data["rooms"], "rooms", "uuid") as unknown as RoomRecord[],
      works: requireArray(data["works"], "works", "uuid") as unknown as WorkRecord[],
      priceList: requireArray(data["priceList"], "priceList", "id") as unknown as PriceItemRecord[],
      settings: requireArray(data["settings"], "settings", "key") as unknown as SettingsRecord[],
    },
  };
}

/**
 * Restores the backup as a full replacement in ONE transaction: either every
 * record lands or the previous database stays intact (§10).
 */
export async function importBackup(backup: BackupFile): Promise<void> {
  await db.transaction("rw", db.projects, db.rooms, db.works, db.priceList, db.settings, async () => {
    await Promise.all([
      db.projects.clear(),
      db.rooms.clear(),
      db.works.clear(),
      db.priceList.clear(),
      db.settings.clear(),
    ]);
    await db.projects.bulkPut(backup.data.projects);
    await db.rooms.bulkPut(backup.data.rooms);
    await db.works.bulkPut(backup.data.works);
    await db.priceList.bulkPut(backup.data.priceList);
    await db.settings.bulkPut(backup.data.settings);
  });
}
