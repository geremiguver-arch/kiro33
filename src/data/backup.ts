/**
 * Backup export/import (F-14, §9.3): a single JSON file with every project,
 * room, work, price-list and settings record plus a schemaVersion. Import
 * rejects a file written by a newer schema with a clear message, validates
 * the shape, and restores in one Dexie transaction after the user confirms
 * the overwrite — a failed import leaves the old database untouched.
 *
 * v3 stage 1: export excludes the trash — records carrying `deletedAt` are
 * NOT written to the backup (soft-deleted data is kept for restoration on
 * the device, never shipped). An encrypted file is refused here with the
 * ENCRYPTED code; decryption lives in src/core/backup-crypto.ts and the UI
 * asks for the password before re-parsing.
 */

import { db, type PriceItemRecord, type ProjectRecord, type RoomRecord, type RoomTemplateRecord, type SettingsRecord, type WorkRecord } from "./db";
import { BACKUP_EXPORT_AT_KEY, LAST_SEEN_AT_KEY, uuid } from "./repo";
import { PERSIST_REQUESTED_KEY } from "./persist";

export const BACKUP_SCHEMA_VERSION = 1;

/** Reminder threshold (v3): a banner appears when the last export is this many days old. */
export const BACKUP_REMINDER_DAYS = 14;

/**
 * App-internal settings that are device state, never backup data (v3): the
 * persist-request fact must survive a replace-import (a re-prompt would
 * break the "request exactly once" contract), and the last-export date is
 * meaningless on another device.
 */
const INTERNAL_SETTINGS_KEYS: ReadonlySet<string> = new Set([PERSIST_REQUESTED_KEY, BACKUP_EXPORT_AT_KEY, LAST_SEEN_AT_KEY]);

/**
 * Import refuses files above this size before parsing (§9.3): a backup is a
 * JSON dump of one contractor's local data, so anything near this bound is
 * not a legitimate SmetaMaster file and would freeze the main thread.
 */
export const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024;

export interface BackupData {
  readonly projects: ProjectRecord[];
  readonly rooms: RoomRecord[];
  readonly works: WorkRecord[];
  readonly priceList: PriceItemRecord[];
  readonly settings: SettingsRecord[];
  /** v4 stage 4: room templates; absent in pre-v4 backups (import reads []). */
  readonly roomTemplates?: RoomTemplateRecord[];
}

export interface BackupFile {
  readonly schemaVersion: number;
  readonly exportedAt: string;
  /** Dexie schema version (db.verno) the data was written under; absent on pre-stage-4 backups. */
  readonly dbRev?: number;
  readonly data: BackupData;
}

export type BackupErrorCode =
  | "SCHEMA_TOO_NEW"
  | "INVALID_FORMAT"
  | "FILE_TOO_LARGE"
  | "DB_TOO_NEW"
  | "INVALID_REFERENCES"
  | "ENCRYPTED";

export class BackupError extends Error {
  readonly code: BackupErrorCode;
  constructor(code: BackupErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = "BackupError";
  }
}

/** Pure reminder math: full days since the last export, null when never exported. */
export function daysSinceExport(lastExportIso: string | null, now: Date): number | null {
  if (lastExportIso === null) return null;
  const last = new Date(lastExportIso);
  if (Number.isNaN(last.getTime())) return null;
  return Math.floor((now.getTime() - last.getTime()) / (24 * 60 * 60 * 1000));
}

/** The projects-screen banner shows when no export exists or the last one is overdue. */
export function backupReminderOverdue(daysSince: number | null): boolean {
  return daysSince === null || daysSince >= BACKUP_REMINDER_DAYS;
}

/** Reads every table; the wire form is pure JSON (no bigint in Dexie records).
 * Trash records (deletedAt set) stay on the device and are not exported (v3). */
export async function exportBackup(): Promise<BackupFile> {
  const [projects, rooms, works, priceList, settings] = await Promise.all([
    db.projects.filter((p) => p.deletedAt === undefined).toArray(),
    db.rooms.filter((r) => r.deletedAt === undefined).toArray(),
    db.works.filter((w) => w.deletedAt === undefined).toArray(),
    db.priceList.toArray(),
    // Device-state keys (persist request, last export) stay out of the file.
    db.settings.filter((s) => !INTERNAL_SETTINGS_KEYS.has(s.key)).toArray(),
  ]);
  return {
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    dbRev: db.verno,
    data: {
      projects,
      rooms,
      works,
      priceList,
      settings,
      // v4 stage 4: templates always ship (they are reusable definitions,
      // not trash); the optional field keeps the reader backward compatible.
      roomTemplates: await db.roomTemplates.toArray(),
    },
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

/** Parses and validates a backup JSON string (size gate, version gates, shape check). */
export function parseBackupJson(json: string): BackupFile {
  if (json.length > MAX_BACKUP_FILE_BYTES) {
    throw new BackupError(
      "FILE_TOO_LARGE",
      `backup file exceeds the ${MAX_BACKUP_FILE_BYTES}-byte import limit`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new BackupError("INVALID_FORMAT", "backup file is not valid JSON");
  }
  if (!isRecord(parsed)) throw new BackupError("INVALID_FORMAT", "backup root must be an object");

  // v3: an encrypted envelope has no readable records — refuse it here so the
  // UI can ask for the password and decrypt first (src/core/backup-crypto.ts).
  if (typeof parsed["encryption"] === "string") {
    throw new BackupError("ENCRYPTED", "backup is password-encrypted; decrypt it before importing");
  }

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
  // expectedDbRev check (§9.3): a backup written under a newer database
  // schema may carry record fields this build does not know — refuse it.
  const dbRev = parsed["dbRev"];
  if (dbRev !== undefined) {
    if (typeof dbRev !== "number" || !Number.isInteger(dbRev) || dbRev < 1) {
      throw new BackupError("INVALID_FORMAT", "backup field \"dbRev\" must be a positive integer");
    }
    if (dbRev > db.verno) {
      throw new BackupError(
        "DB_TOO_NEW",
        `backup was written by a newer app version (database schema ${dbRev} > ${db.verno}); update the app first`,
      );
    }
  }
  const data = parsed["data"];
  if (!isRecord(data)) throw new BackupError("INVALID_FORMAT", "backup is missing its data object");
  if (typeof parsed["exportedAt"] !== "string") throw new BackupError("INVALID_FORMAT", "backup is missing exportedAt");

  return {
    schemaVersion,
    exportedAt: parsed["exportedAt"],
    // exactOptionalPropertyTypes: only set the key when the file carries it.
    ...(dbRev !== undefined ? { dbRev } : {}),
    data: {
      projects: requireArray(data["projects"], "projects", "uuid") as unknown as ProjectRecord[],
      rooms: requireArray(data["rooms"], "rooms", "uuid") as unknown as RoomRecord[],
      works: requireArray(data["works"], "works", "uuid") as unknown as WorkRecord[],
      priceList: requireArray(data["priceList"], "priceList", "id") as unknown as PriceItemRecord[],
      settings: requireArray(data["settings"], "settings", "key") as unknown as SettingsRecord[],
      // Pre-v4 backups carry no roomTemplates; an array shape is enforced.
      ...(data["roomTemplates"] !== undefined
        ? { roomTemplates: requireArray(data["roomTemplates"], "roomTemplates", "uuid") as unknown as RoomTemplateRecord[] }
        : {}),
    },
  };
}

/**
 * Restores the backup as a full replacement in ONE transaction: either every
 * record lands or the previous database stays intact (§10).
 */
export async function importBackup(backup: BackupFile): Promise<void> {
  // Six tables exceed the individual-table overloads; the array form is the
  // documented Dexie path for many-table transactions.
  await db.transaction("rw", [db.projects, db.rooms, db.works, db.priceList, db.settings, db.roomTemplates], async () => {
    // Device state (persist request, last export) never travels in a backup,
    // so a replace-import must carry it across its own settings clear.
    const deviceState = await db.settings.where("key").anyOf([...INTERNAL_SETTINGS_KEYS]).toArray();
    await Promise.all([
      db.projects.clear(),
      db.rooms.clear(),
      db.works.clear(),
      db.priceList.clear(),
      db.settings.clear(),
      db.roomTemplates.clear(),
    ]);
    await db.projects.bulkPut(backup.data.projects);
    await db.rooms.bulkPut(backup.data.rooms);
    await db.works.bulkPut(backup.data.works);
    await db.priceList.bulkPut(backup.data.priceList);
    await db.settings.bulkPut(backup.data.settings);
    await db.roomTemplates.bulkPut(backup.data.roomTemplates ?? []);
    if (deviceState.length > 0) await db.settings.bulkPut(deviceState);
  });
}

/** Integrity issue kinds the preview can report; the UI maps them to localized text. */
export type BackupIntegrityIssueKind = "ORPHAN_ROOM" | "ORPHAN_WORK" | "DUPLICATE_ID";

export interface BackupIntegrityIssue {
  readonly kind: BackupIntegrityIssueKind;
  readonly count: number;
}

export interface BackupPreview {
  readonly projectCount: number;
  readonly roomCount: number;
  readonly workCount: number;
  readonly priceCount: number;
  readonly integrityValid: boolean;
  readonly issues: readonly BackupIntegrityIssue[];
}

/**
 * Pure preview of a parsed backup (§9.3 «Добавить копии»): record counts plus
 * a referential-integrity check over the file itself — every room must point
 * at a project in the file, every work at at least one room in the file, and
 * no id may repeat. Counts drive the confirmation texts, the issues block a
 * copy import (remapping broken links would silently drop work assignments).
 */
export function previewBackup(backup: BackupFile): BackupPreview {
  const counts = new Map<BackupIntegrityIssueKind, number>();
  const flag = (kind: BackupIntegrityIssueKind): void => {
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  };
  const projectIds = new Set<string>();
  for (const project of backup.data.projects) {
    if (projectIds.has(project.uuid)) flag("DUPLICATE_ID");
    projectIds.add(project.uuid);
  }
  const roomIds = new Set<string>();
  for (const room of backup.data.rooms) {
    if (roomIds.has(room.uuid)) flag("DUPLICATE_ID");
    roomIds.add(room.uuid);
    if (!projectIds.has(room.projectUuid)) flag("ORPHAN_ROOM");
  }
  for (const work of backup.data.works) {
    if (work.roomUuids.length === 0 || work.roomUuids.some((roomUuid) => !roomIds.has(roomUuid))) {
      flag("ORPHAN_WORK");
    }
  }
  return {
    projectCount: backup.data.projects.length,
    roomCount: backup.data.rooms.length,
    workCount: backup.data.works.length,
    priceCount: backup.data.priceList.length,
    integrityValid: counts.size === 0,
    issues: [...counts.entries()].map(([kind, count]) => ({ kind, count })),
  };
}

export interface AddCopiesResult {
  readonly projectCount: number;
  readonly roomCount: number;
  readonly workCount: number;
}

/**
 * "Add copies" import (§9.3): every project, room and work from the file is
 * re-inserted under a fresh id with all references remapped (rooms → their
 * new project, works → their new rooms and project); prices and settings are
 * app-global and stay untouched. Runs in one transaction, so a failure leaves
 * the current database intact.
 */
export async function importBackupAdditive(backup: BackupFile): Promise<AddCopiesResult> {
  if (!previewBackup(backup).integrityValid) {
    throw new BackupError("INVALID_REFERENCES", "backup records reference missing projects or rooms");
  }
  const projectIds = new Set(backup.data.projects.map((p) => p.uuid));
  const roomIds = new Set(backup.data.rooms.map((r) => r.uuid));

  return db.transaction("rw", db.projects, db.rooms, db.works, async () => {
    const projectMap = new Map<string, string>();
    for (const project of backup.data.projects) projectMap.set(project.uuid, uuid());
    const roomMap = new Map<string, string>();
    for (const room of backup.data.rooms) roomMap.set(room.uuid, uuid());

    await db.projects.bulkPut(backup.data.projects.map((project) => ({ ...project, uuid: projectMap.get(project.uuid)! })));
    await db.rooms.bulkPut(
      backup.data.rooms.map((room) => ({ ...room, uuid: roomMap.get(room.uuid)!, projectUuid: projectMap.get(room.projectUuid)! })),
    );
    await db.works.bulkPut(
      backup.data.works.map((work) => ({
        ...work,
        uuid: uuid(),
        projectUuid: projectMap.get(work.projectUuid) ?? work.projectUuid,
        roomUuids: work.roomUuids.map((roomUuid) => roomMap.get(roomUuid) ?? roomUuid),
      })),
    );
    return {
      projectCount: projectIds.size,
      roomCount: roomIds.size,
      workCount: backup.data.works.length,
    };
  });
}
