/**
 * Data access over Dexie (F-12, §10/§11): every multi-record mutation runs
 * inside one transaction so a reload can never observe a half-written
 * recalculation. The save status shown in the UI ("Saving… / Saved /
 * Not saved") flips only after the transaction resolves — a confirmed
 * IndexedDB write.
 */

import { DEFAULT_PRICE_LIST } from "./defaults";
import { db, type ManualEditData, type PriceItemRecord, type ProjectRecord, type ProjectStatus, type RoomRecord, type WorkRecord } from "./db";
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

function nowIso(): string {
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
  return record.uuid;
}

/**
 * Explicit estimate confirmation (v2.3.4): the only way a project leaves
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

/** Cascade delete (§10): project + rooms + works in one transaction. */
export async function deleteProjectCascade(projectUuid: string): Promise<void> {
  await db.transaction("rw", db.projects, db.rooms, db.works, async () => {
    const rooms = await db.rooms.where("projectUuid").equals(projectUuid).toArray();
    const roomIds = rooms.map((r) => r.uuid);
    await db.rooms.bulkDelete(roomIds);
    await db.works.where("projectUuid").equals(projectUuid).delete();
    await db.projects.delete(projectUuid);
  });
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

    const rooms = await db.rooms.where("projectUuid").equals(projectUuid).sortBy("order");
    for (const room of rooms) {
      const newRoomUuid = uuid();
      await db.rooms.put({ ...room, uuid: newRoomUuid, projectUuid: copyId, rev: 0 });
      const projectWorks = await db.works.where("projectUuid").equals(projectUuid).toArray();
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
  works: readonly { params: Record<string, unknown>; manualEdits: ManualEditData[]; calculator: "PL" | "TI"; resultJson: string | null }[];
}

/**
 * Works of one room. roomUuids is an array column and IndexedDB does not
 * index it per-element here, so matching runs over the projectUuid index
 * with an in-memory filter — one index read per project, correct results.
 */
export async function worksOfRoom(projectUuid: string, roomUuid: string): Promise<WorkRecord[]> {
  const projectWorks = await db.works.where("projectUuid").equals(projectUuid).toArray();
  return projectWorks.filter((w) => w.roomUuids[0] === roomUuid);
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
  const rooms = await db.rooms.where("projectUuid").equals(projectUuid).sortBy("order");
  const works = await db.works.where("projectUuid").equals(projectUuid).toArray();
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
