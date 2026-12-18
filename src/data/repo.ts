/**
 * Data access over Dexie (F-12, §10/§11): every multi-record mutation runs
 * inside one transaction so a reload can never observe a half-written
 * recalculation. The save status shown in the UI ("Saving… / Saved /
 * Not saved") flips only after the transaction resolves — a confirmed
 * IndexedDB write.
 */

import { DEFAULT_PRICE_LIST } from "./defaults";
import { db, type ManualEditData, type PriceItemRecord, type ProjectRecord, type ProjectStatus, type RoomRecord, type WorkRecord } from "./db";
import { ensurePersistentStorage } from "./persist";
import { REGION_REGISTRY_VERSION, regionProfile, type RegionId, type UiLocale } from "./regions";
import type { PriceMap } from "../app/model/workflow";

export function uuid(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // crypto.randomUUID is unavailable on insecure origins; RFC4122 v4 via getRandomValues.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** UTC ISO timestamp for record stamps; exported for sibling data modules. */
export function nowIso(): string {
  return new Date().toISOString();
}

/** Reads the price list, seeding demo prices on first run (F-10). */
export async function loadPriceMap(): Promise<PriceMap> {
  const stored = await db.priceList.toArray();
  if (stored.length === 0) {
    const seeded: PriceItemRecord[] = DEFAULT_PRICE_LIST.map((item) => ({
      id: item.id,
      rev: 0,
      priceMinor: item.priceMinor,
      updatedAt: nowIso(),
    }));
    await db.priceList.bulkPut(seeded);
    return new Map(seeded.map((p) => [p.id, p.priceMinor]));
  }
  return new Map(stored.map((p) => [p.id, p.priceMinor]));
}

export async function savePriceMinor(id: string, priceMinor: number): Promise<void> {
  const existing = await db.priceList.get(id);
  await db.priceList.put({
    id,
    rev: (existing?.rev ?? 0) + 1,
    priceMinor,
    updatedAt: nowIso(),
  });
}

export function newProject(
  name: string,
  address: string | null,
  region: RegionId = "US",
): ProjectRecord {
  const ts = nowIso();
  // Regional snapshot copied from the registry at creation (REG-DATA, F-14).
  const profile = regionProfile(region);
  return {
    uuid: uuid(),
    rev: 0,
    name,
    address,
    clientName: null,
    createdAt: ts,
    updatedAt: ts,
    region: profile.region,
    currency: profile.currency,
    unitSystem: profile.defaultUnitSystem,
    formatLocale: profile.formatLocale,
    locale: "en-US",
    taxType: profile.taxType,
    taxMode: "NONE",
    taxRatePct: null,
    regionProfileVersion: REGION_REGISTRY_VERSION,
    status: "PRELIMINARY",
  };
}

export async function createProject(name: string, address: string | null): Promise<string> {
  // The current settings region applies to NEW projects only (F-14):
  // existing projects keep their regional snapshot.
  const settings = await loadAppSettings();
  const record = newProject(name, address, settings.region);
  await db.projects.put(record);
  // v3 data safety: the first project save is the one chance to ask for
  // persistent storage; the request happens exactly once and must never
  // break the save itself.
  try {
    await ensurePersistentStorage();
  } catch {
    // Best-effort background request; the Storage status in Settings always
    // shows the real state, so a failure here loses nothing.
  }
  return record.uuid;
}

/**
 * Explicit estimate confirmation (v2): the only way a project leaves
 * PRELIMINARY. Runs in a transaction so the rev counter stays monotonic.
 */
export async function setProjectStatus(projectUuid: string, status: ProjectStatus): Promise<void> {
  await db.transaction("rw", db.projects, async () => {
    const project = await db.projects.get(projectUuid);
    if (!project) throw new Error(`project not found: ${projectUuid}`);
    await db.projects.put({ ...project, status, rev: project.rev + 1, updatedAt: nowIso() });
  });
}

export async function renameProject(projectUuid: string, name: string): Promise<void> {
  await db.transaction("rw", db.projects, async () => {
    const project = await db.projects.get(projectUuid);
    if (!project) throw new Error(`project not found: ${projectUuid}`);
    await db.projects.put({ ...project, name, rev: project.rev + 1, updatedAt: nowIso() });
  });
}

/** Cascade delete (§10): project + rooms + works in one transaction.
 * v3: this is the HARD delete — used by "delete forever" in the trash and by
 * the auto-purge; the projects screen now deletes softly via trashProject. */
export async function deleteProjectCascade(projectUuid: string): Promise<void> {
  await db.transaction("rw", db.projects, db.rooms, db.works, async () => {
    const rooms = await db.rooms.where("projectUuid").equals(projectUuid).toArray();
    const roomIds = rooms.map((r) => r.uuid);
    await db.rooms.bulkDelete(roomIds);
    await db.works.where("projectUuid").equals(projectUuid).delete();
    await db.projects.delete(projectUuid);
  });
}

// ---------------------------------------------------------------------------
// Trash (v3 stage 1, data safety): soft delete via the `deletedAt` field.
// A trashed project/room keeps its whole cascade so it can be restored
// exactly; lists and backups treat deletedAt records as absent.
// ---------------------------------------------------------------------------

/** Days a record stays in the trash before the auto-purge removes it. */
export const TRASH_RETENTION_DAYS = 30;

// Clock-jump guard (v4): the purge is irreversible, so a wrong system clock
// must never arm it. `lastSeenAt` is a monotonic watermark — the newest
// instant ever observed on this device, updated on every app start and
// every trash open. If the wall clock falls behind it, the clock was moved
// back and the sweep waits until the clock catches up again.
export const LAST_SEEN_AT_KEY = "lastSeenAt";

export async function loadLastSeenAt(): Promise<string | null> {
  const record = await db.settings.get(LAST_SEEN_AT_KEY);
  const value = record?.value;
  if (value && typeof value === "object" && typeof (value as Record<string, unknown>)["lastSeenAt"] === "string") {
    return (value as { lastSeenAt: string }).lastSeenAt;
  }
  return null;
}

/** Records the observation instant; never lowered by a backward clock jump. */
export async function markSeen(now: Date = new Date()): Promise<void> {
  const existing = await loadLastSeenAt();
  if (existing !== null && new Date(existing).getTime() >= now.getTime()) return;
  await db.settings.put({ key: LAST_SEEN_AT_KEY, value: { lastSeenAt: now.toISOString() }, updatedAt: nowIso() });
}

/**
 * Expired = soft-deleted longer than TRASH_RETENTION_DAYS ago. A deletion
 * stamp in the future (clock set ahead) never counts as expired — the age
 * of such a record is not trusted until the clock passes it honestly.
 */
function isExpired(deletedAt: string | undefined, cutoff: string, now: string): boolean {
  if (deletedAt === undefined) return false;
  if (deletedAt > now) return false;
  return deletedAt < cutoff;
}

/** Soft delete keeps the record but hides it everywhere; one timestamp marks the whole cascade. */
function markDeleted<T extends { deletedAt?: string }>(record: T, deletedAt: string): T & { deletedAt: string } {
  return { ...record, deletedAt };
}

/** Removing an optional property (restore) needs an explicit key drop under exactOptionalPropertyTypes. */
function stripDeletedAt<T extends { deletedAt?: string }>(record: T): Omit<T, "deletedAt"> {
  const copy = { ...record } as Partial<T>;
  delete copy["deletedAt"];
  return copy as Omit<T, "deletedAt">;
}

/** Soft delete of a whole project: project, rooms and works in one transaction. */
export async function trashProject(projectUuid: string): Promise<void> {
  const ts = nowIso();
  await db.transaction("rw", db.projects, db.rooms, db.works, async () => {
    const project = await db.projects.get(projectUuid);
    if (!project) throw new Error(`project not found: ${projectUuid}`);
    await db.projects.put(markDeleted(project, ts));
    const rooms = await db.rooms.where("projectUuid").equals(projectUuid).toArray();
    await db.rooms.bulkPut(rooms.map((room) => markDeleted(room, ts)));
    await db.works.where("projectUuid").equals(projectUuid).modify({ deletedAt: ts });
  });
}

/** Soft delete of one room and its works; the project stays alive. */
export async function trashRoom(projectUuid: string, roomUuid: string): Promise<void> {
  const ts = nowIso();
  await db.transaction("rw", db.rooms, db.works, async () => {
    const room = await db.rooms.get(roomUuid);
    if (!room) throw new Error(`room not found: ${roomUuid}`);
    await db.rooms.put(markDeleted(room, ts));
    const works = await db.works.where("projectUuid").equals(projectUuid).toArray();
    const roomWorks = works.filter((w) => w.roomUuids[0] === roomUuid);
    await db.works.bulkPut(roomWorks.map((work) => markDeleted(work, ts)));
  });
}

/** Restores a project with its full cascade (rooms that were individually trashed come back too). */
export async function restoreProject(projectUuid: string): Promise<void> {
  await db.transaction("rw", db.projects, db.rooms, db.works, async () => {
    const project = await db.projects.get(projectUuid);
    if (!project) return;
    await db.projects.put(stripDeletedAt(project));
    await db.rooms.where("projectUuid").equals(projectUuid).modify((room) => {
      delete room["deletedAt"];
    });
    await db.works.where("projectUuid").equals(projectUuid).modify((work) => {
      delete work["deletedAt"];
    });
  });
}

/** Restores one room and its works; the project itself is untouched. */
export async function restoreRoom(projectUuid: string, roomUuid: string): Promise<void> {
  await db.transaction("rw", db.rooms, db.works, async () => {
    const room = await db.rooms.get(roomUuid);
    if (!room) return;
    await db.rooms.put(stripDeletedAt(room));
    const works = await db.works.where("projectUuid").equals(projectUuid).toArray();
    const roomWorks = works.filter((w) => w.roomUuids[0] === roomUuid);
    await db.works.bulkPut(roomWorks.map(stripDeletedAt));
  });
}

export interface TrashEntry {
  readonly kind: "project" | "room";
  readonly uuid: string;
  readonly name: string;
  readonly deletedAt: string;
  /** Rooms only: the owning project id (for restoreRoom). */
  readonly projectUuid: string | null;
}

/**
 * The trash listing: trashed projects plus individually trashed rooms whose
 * project is NOT itself in the trash (a trashed project already stands for
 * its rooms — listing both would duplicate the cascade).
 */
export async function listTrash(): Promise<TrashEntry[]> {
  const projects = await db.projects.toArray();
  const rooms = await db.rooms.toArray();
  const trashedProjects = projects.filter((p) => p.deletedAt !== undefined);
  const trashedProjectIds = new Set(trashedProjects.map((p) => p.uuid));
  const entries: TrashEntry[] = trashedProjects.map((p) => ({
    kind: "project",
    uuid: p.uuid,
    name: p.name,
    deletedAt: p.deletedAt!,
    projectUuid: null,
  }));
  for (const room of rooms) {
    if (room.deletedAt === undefined) continue;
    if (trashedProjectIds.has(room.projectUuid)) continue;
    const owner = projects.find((p) => p.uuid === room.projectUuid);
    if (owner === undefined || owner.deletedAt !== undefined) continue;
    entries.push({ kind: "room", uuid: room.uuid, name: room.name, deletedAt: room.deletedAt, projectUuid: room.projectUuid });
  }
  return entries.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : a.deletedAt > b.deletedAt ? -1 : 0));
}

/** Hard delete from the trash: room + its works, one transaction (§10). */
export async function deleteRoomForever(projectUuid: string, roomUuid: string): Promise<void> {
  await db.transaction("rw", db.rooms, db.works, async () => {
    const works = await db.works.where("projectUuid").equals(projectUuid).toArray();
    await db.works.bulkDelete(works.filter((w) => w.roomUuids[0] === roomUuid).map((w) => w.uuid));
    await db.rooms.delete(roomUuid);
  });
}

/**
 * Auto-purge (v3): permanently removes projects and rooms soft-deleted more
 * than TRASH_RETENTION_DAYS ago, with their works. Returns the number of
 * removed top-level items. Safe to run at any time (app start, trash open).
 */
export async function purgeExpiredTrash(now: Date = new Date()): Promise<number> {
  // Clock backward (v4): the wall clock is behind the last observed instant,
  // so nothing can be trusted as expired yet — the sweep waits until the
  // clock is stable again (now ≥ lastSeenAt). The safe direction is keep.
  const lastSeen = await loadLastSeenAt();
  if (lastSeen !== null && now.getTime() < new Date(lastSeen).getTime()) return 0;

  const nowIso_ = now.toISOString();
  const cutoff = new Date(now.getTime() - TRASH_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  let purged = 0;
  await db.transaction("rw", db.projects, db.rooms, db.works, async () => {
    const projects = await db.projects.toArray();
    const rooms = await db.rooms.toArray();

    const expiredProjects = projects.filter((p) => isExpired(p.deletedAt, cutoff, nowIso_));
    const expiredProjectIds = new Set(expiredProjects.map((p) => p.uuid));
    const projectById = new Map(projects.map((p) => [p.uuid, p]));

    // Rooms expired on their own: their project is alive (a later project
    // trash overwrites the room's timestamp, so a stale room always points
    // at a live project — or at nothing, an orphan from older data).
    const expiredRooms = rooms.filter((room) => {
      if (!isExpired(room.deletedAt, cutoff, nowIso_)) return false;
      const owner = projectById.get(room.projectUuid);
      return owner === undefined || owner.deletedAt === undefined;
    });

    if (expiredProjectIds.size > 0) {
      const projectRooms = rooms.filter((r) => expiredProjectIds.has(r.projectUuid));
      await db.projects.bulkDelete([...expiredProjectIds]);
      await db.rooms.bulkDelete(projectRooms.map((r) => r.uuid));
      await db.works.where("projectUuid").anyOf([...expiredProjectIds]).delete();
      purged += expiredProjectIds.size;
    }
    for (const room of expiredRooms) {
      await deleteRoomForever(room.projectUuid, room.uuid);
      purged += 1;
    }
  });
  return purged;
}

/**
 * Duplication with fresh identities (§10): the copy gets new UUIDs for the
 * project, every room and every work; result snapshots are dropped so the
 * copy recalculates from its own parameters.
 */
export async function duplicateProject(projectUuid: string, name: string): Promise<string> {
  const copyId = uuid();
  await db.transaction("rw", db.projects, db.rooms, db.works, async () => {
    const source = await db.projects.get(projectUuid);
    if (!source) throw new Error(`project not found: ${projectUuid}`);
    const ts = nowIso();
    // The duplicate is a fresh estimate: it starts over as PRELIMINARY even
    // when the source was already confirmed.
    await db.projects.put({ ...source, uuid: copyId, name, rev: 0, createdAt: ts, updatedAt: ts, status: "PRELIMINARY" });

    const rooms = (await db.rooms.where("projectUuid").equals(projectUuid).sortBy("order")).filter(
      (room) => room.deletedAt === undefined,
    );
    for (const room of rooms) {
      const newRoomUuid = uuid();
      await db.rooms.put({ ...room, uuid: newRoomUuid, projectUuid: copyId, rev: 0 });
      const projectWorks = (await db.works.where("projectUuid").equals(projectUuid).toArray()).filter(
        (work) => work.deletedAt === undefined,
      );
      const works = projectWorks.filter((w) => w.roomUuids[0] === room.uuid);
      for (const work of works) {
        await db.works.put({
          ...work,
          uuid: uuid(),
          projectUuid: copyId,
          roomUuids: [newRoomUuid],
          rev: 0,
          resultJson: null,
        });
      }
    }
  });
  return copyId;
}

export interface RoomWorkDraft {
  room: RoomRecord;
  /** Works of this room with their recalculated snapshot (F-12). */
  works: readonly { params: Record<string, unknown>; manualEdits: ManualEditData[]; calculator: "PL" | "TI" | "PA"; resultJson: string | null }[];
}

/**
 * Works of one room. roomUuids is an array column and IndexedDB does not
 * index it per-element here, so matching runs over the projectUuid index
 * with an in-memory filter — one index read per project, correct results.
 */
export async function worksOfRoom(projectUuid: string, roomUuid: string): Promise<WorkRecord[]> {
  const projectWorks = await db.works.where("projectUuid").equals(projectUuid).toArray();
  return projectWorks.filter((w) => w.deletedAt === undefined && w.roomUuids[0] === roomUuid);
}

/**
 * Atomic room + works write (F-12): parameters and the recalculation result
 * snapshot land in one transaction — a confirmed IndexedDB write or nothing.
 */
export async function saveRoomWithWorks(draft: RoomWorkDraft): Promise<void> {
  await db.transaction("rw", db.rooms, db.works, async () => {
    const existingRoom = await db.rooms.get(draft.room.uuid);
    const roomRev = existingRoom ? existingRoom.rev + 1 : 0;
    await db.rooms.put({ ...draft.room, rev: roomRev });

    const projectWorks = await db.works.where("projectUuid").equals(draft.room.projectUuid).toArray();
    const existingWorks = projectWorks.filter((w) => w.roomUuids[0] === draft.room.uuid);
    const keptIds = new Set(draft.works.map((w) => w.params["workUuid"] as string));

    for (const work of draft.works) {
      const workUuid = work.params["workUuid"];
      if (typeof workUuid !== "string") throw new Error("work draft is missing workUuid");
      const existing = await db.works.get(workUuid);
      const record: WorkRecord = {
        uuid: workUuid,
        projectUuid: draft.room.projectUuid,
        roomUuids: [draft.room.uuid],
        rev: existing ? existing.rev + 1 : 0,
        calculator: work.calculator,
        params: work.params,
        manualEdits: work.manualEdits,
        resultJson: work.resultJson,
        order: existing?.order ?? existingWorks.length,
      };
      await db.works.put(record);
    }
    const removed = existingWorks.filter((w) => !keptIds.has(w.uuid));
    if (removed.length > 0) await db.works.bulkDelete(removed.map((w) => w.uuid));
  });
}

export interface ProjectData {
  project: ProjectRecord;
  rooms: RoomRecord[];
  works: WorkRecord[];
}

export async function loadProjectData(projectUuid: string): Promise<ProjectData | null> {
  const project = await db.projects.get(projectUuid);
  if (!project) return null;
  // Trash records are invisible everywhere (v3): a soft-deleted room or work
  // never reaches the screens or the totals.
  const rooms = (await db.rooms.where("projectUuid").equals(projectUuid).sortBy("order")).filter(
    (room) => room.deletedAt === undefined,
  );
  const works = (await db.works.where("projectUuid").equals(projectUuid).toArray()).filter(
    (work) => work.deletedAt === undefined,
  );
  return { project, rooms, works };
}

// ---------------------------------------------------------------------------
// Settings (contractor profile + app-level region/language, F-14)
// ---------------------------------------------------------------------------

export const PROFILE_KEY = "contractorProfile";
export const APP_SETTINGS_KEY = "appSettings";

export interface ContractorProfileData {
  name: string;
  phone: string;
  email: string;
}

/** App-level settings: the region for NEW projects and the UI language.
 * Independent by design (REG-T-US): the language never sets the region. */
export interface AppSettingsData {
  region: RegionId;
  uiLanguage: UiLocale;
}

const DEFAULT_APP_SETTINGS: AppSettingsData = { region: "US", uiLanguage: "en-US" };

export async function loadAppSettings(): Promise<AppSettingsData> {
  const record = await db.settings.get(APP_SETTINGS_KEY);
  const value = record?.value;
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    const region = v["region"] === "UA" || v["region"] === "RU" || v["region"] === "PL" ? v["region"] : "US";
    const uiLanguage: UiLocale =
      v["uiLanguage"] === "es-US" || v["uiLanguage"] === "ru-RU" || v["uiLanguage"] === "pl-PL"
        ? v["uiLanguage"]
        : "en-US";
    return { region, uiLanguage };
  }
  return DEFAULT_APP_SETTINGS;
}

export async function saveAppSettings(settings: AppSettingsData): Promise<void> {
  await db.settings.put({ key: APP_SETTINGS_KEY, value: settings, updatedAt: nowIso() });
}

export async function loadProfile(): Promise<ContractorProfileData> {
  const record = await db.settings.get(PROFILE_KEY);
  const value = record?.value;
  if (value && typeof value === "object" && "name" in value) {
    const v = value as Record<string, unknown>;
    return {
      name: typeof v["name"] === "string" ? v["name"] : "",
      phone: typeof v["phone"] === "string" ? v["phone"] : "",
      email: typeof v["email"] === "string" ? v["email"] : "",
    };
  }
  return { name: "", phone: "", email: "" };
}

export async function saveProfile(profile: ContractorProfileData): Promise<void> {
  await db.settings.put({ key: PROFILE_KEY, value: profile, updatedAt: nowIso() });
}

/** v3: UTC ISO timestamp of the last successful backup export (settings store). */
export const BACKUP_EXPORT_AT_KEY = "lastBackupExportAt";

export async function markBackupExported(exportedAt: Date = new Date()): Promise<void> {
  await db.settings.put({ key: BACKUP_EXPORT_AT_KEY, value: { exportedAt: exportedAt.toISOString() }, updatedAt: nowIso() });
}

export async function loadLastBackupExportAt(): Promise<string | null> {
  const record = await db.settings.get(BACKUP_EXPORT_AT_KEY);
  const value = record?.value;
  if (value && typeof value === "object" && typeof (value as Record<string, unknown>)["exportedAt"] === "string") {
    return (value as { exportedAt: string }).exportedAt;
  }
  return null;
}
