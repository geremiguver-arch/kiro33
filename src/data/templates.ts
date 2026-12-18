/**
 * Room templates (v4 stage 4): a named set of works with their settings,
 * reusable across projects. Storing (Dexie v6 `roomTemplates` store), apply,
 * list and delete.
 *
 * Trash policy (decision, documented in SPEC.md): the trash does NOT touch
 * templates. Projects and rooms are estimate records — soft delete keeps
 * them restorable; a template is a reusable definition with no estimate
 * data, so it deletes permanently through an explicit button (with a
 * ConfirmDialog). Backups DO include templates (round-trip tested).
 */

import { db, type RoomTemplateRecord, type RoomTemplateWork, type RoomRecord, type WorkRecord } from "./db";
import { nowIso, uuid } from "./repo";

export interface RoomTemplateSummary {
  readonly uuid: string;
  readonly name: string;
  readonly workCount: number;
  readonly unitSystem: RoomTemplateRecord["unitSystem"];
  readonly updatedAt: string;
}

/** Templates are few; a full read + sort by name is fine (§10 shape). */
export async function listRoomTemplates(): Promise<RoomTemplateSummary[]> {
  const all = await db.roomTemplates.toArray();
  return all
    .map((tpl) => ({
      uuid: tpl.uuid,
      name: tpl.name,
      workCount: tpl.works.length,
      unitSystem: tpl.unitSystem,
      updatedAt: tpl.updatedAt,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function getRoomTemplate(templateUuid: string): Promise<RoomTemplateRecord | undefined> {
  return db.roomTemplates.get(templateUuid);
}

export async function deleteRoomTemplate(templateUuid: string): Promise<void> {
  await db.roomTemplates.delete(templateUuid);
}

/** Pure conversion of live room works to template works (identity stripped). */
export function worksToTemplateWorks(works: readonly WorkRecord[]): RoomTemplateWork[] {
  return works
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((work, index) => ({
      workUuid: work.uuid,
      calculator: work.calculator,
      params: work.params,
      manualEdits: work.manualEdits.map((edit) => structuredClone(edit)),
      order: index,
    }));
}

/** Persists a room's works (or an explicit set) as a new template. */
export async function saveRoomAsTemplate(
  room: RoomRecord,
  works: readonly WorkRecord[],
  name: string,
): Promise<string> {
  const ts = nowIso();
  const record: RoomTemplateRecord = {
    uuid: uuid(),
    rev: 0,
    name,
    createdAt: ts,
    updatedAt: ts,
    unitSystem: room.lengthM !== undefined && room.lengthM !== null ? "metric" : "imperial",
    works: worksToTemplateWorks(works),
  };
  await db.roomTemplates.put(record);
  return record.uuid;
}

export interface ApplyTemplateResult {
  readonly room: RoomRecord;
  /** Fresh WorkRecords (resultJson dropped, new ids) — the template is untouched. */
  readonly works: WorkRecord[];
}

/**
 * Pure application of a template to a project: builds a new room plus its
 * works with fresh identities. The template record is read but never
 * mutated; every work gets a new workUuid and an empty recalc snapshot.
 * Unit system: template params are copied verbatim — the caller passes the
 * project's unit system so the UI can warn on a mismatch before applying.
 */
export function buildRoomFromTemplate(
  template: RoomTemplateRecord,
  projectUuid: string,
  order: number,
  roomName: string,
  projectUnitSystem: RoomTemplateRecord["unitSystem"],
): ApplyTemplateResult {
  const room: RoomRecord = {
    uuid: uuid(),
    projectUuid,
    rev: 0,
    name: roomName,
    order,
    lengthFt: "",
    widthFt: "",
    heightFt: "",
    ...(projectUnitSystem === "metric" ? { lengthM: "5", widthM: "4", heightM: "2.7" } : {}),
    panoramicWalls: [],
    openingGroups: [],
    comment: null,
  };
  const works: WorkRecord[] = template.works
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((work, index) => {
      // The repo contract keys a work by params.workUuid — the fresh work id
      // must replace the template's, or a later save would resurrect old ids.
      const workUuid = uuid();
      return {
        uuid: workUuid,
        projectUuid,
        roomUuids: [room.uuid],
        rev: 0,
        calculator: work.calculator,
        params: { ...structuredClone(work.params), workUuid },
        manualEdits: work.manualEdits.map((edit) => structuredClone(edit)),
        resultJson: null,
        order: index,
      };
    });
  return { room, works };
}

/** Applies a template in one transaction: room + works land or nothing does. */
export async function applyRoomTemplate(
  templateUuid: string,
  projectUuid: string,
  order: number,
  roomName: string,
  projectUnitSystem: RoomTemplateRecord["unitSystem"],
): Promise<string> {
  const template = await db.roomTemplates.get(templateUuid);
  if (!template) throw new Error(`room template not found: ${templateUuid}`);
  const draft = buildRoomFromTemplate(template, projectUuid, order, roomName, projectUnitSystem);
  await db.transaction("rw", db.rooms, db.works, async () => {
    await db.rooms.put(draft.room);
    await db.works.bulkPut(draft.works);
  });
  return draft.room.uuid;
}

/** Renames a template (rev bump keeps the monotonic counter contract). */
export async function renameRoomTemplate(templateUuid: string, name: string): Promise<void> {
  await db.transaction("rw", db.roomTemplates, async () => {
    const template = await db.roomTemplates.get(templateUuid);
    if (!template) throw new Error(`room template not found: ${templateUuid}`);
    await db.roomTemplates.put({ ...template, name, rev: template.rev + 1, updatedAt: nowIso() });
  });
}
