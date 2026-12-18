/**
 * Room templates (v4 stage 4): save a room's works as a template, apply it to
 * a project (fresh identities, template untouched), backup round-trip with
 * templates included. Runs over fake-indexeddb.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type RoomRecord } from "./db";
import { createProject, loadPriceMap, loadProjectData, saveRoomWithWorks, uuid } from "./repo";
import {
  applyRoomTemplate,
  buildRoomFromTemplate,
  deleteRoomTemplate,
  getRoomTemplate,
  listRoomTemplates,
  saveRoomAsTemplate,
} from "./templates";
import { backupToJson, exportBackup, importBackup, parseBackupJson } from "./backup";
import { DEFAULT_PLASTER_PARAMS, DEFAULT_TILE_PARAMS, readAdjustments } from "../app/model/workflow";

async function seedRoomWithWorks(): Promise<{ projectUuid: string; room: RoomRecord }> {
  const projectUuid = await createProject("Template House", null);
  const room: RoomRecord = {
    uuid: uuid(),
    projectUuid,
    rev: 0,
    name: "Bathroom",
    order: 0,
    lengthFt: "10",
    widthFt: "8",
    heightFt: "8",
    panoramicWalls: [],
    openingGroups: [],
    comment: null,
  };
  await saveRoomWithWorks({
    room,
    works: [
      {
        params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "tw-1" },
        manualEdits: [],
        calculator: "PL",
        resultJson: null,
      },
      {
        params: { ...structuredClone(DEFAULT_TILE_PARAMS), workUuid: "tw-2" },
        manualEdits: [],
        calculator: "TI",
        resultJson: null,
      },
    ],
  });
  return { projectUuid, room };
}

beforeEach(async () => {
  await Promise.all([
    db.projects.clear(),
    db.rooms.clear(),
    db.works.clear(),
    db.priceList.clear(),
    db.settings.clear(),
    db.roomTemplates.clear(),
  ]);
});

describe("room templates: save and apply", () => {
  it("saves a room's works as a template and lists it", async () => {
    const { room } = await seedRoomWithWorks();
    const works = await db.works.toArray();
    const templateId = await saveRoomAsTemplate(room, works, "Bathroom set");
    expect(templateId).not.toBe("");

    const templates = await listRoomTemplates();
    expect(templates).toHaveLength(1);
    expect(templates[0]!.name).toBe("Bathroom set");
    expect(templates[0]!.workCount).toBe(2);
  });

  it("applies a template: a new room with the same work set, template untouched", async () => {
    const { projectUuid, room } = await seedRoomWithWorks();
    const works = await db.works.toArray();
    const templateId = await saveRoomAsTemplate(room, works, "Bathroom set");
    const before = await getRoomTemplate(templateId);

    const prices = await loadPriceMap();
    void prices;
    const newRoomUuid = await applyRoomTemplate(templateId, projectUuid, 1, "Bathroom copy", "imperial");
    expect(newRoomUuid).not.toBe(room.uuid);

    // The project now holds two rooms; the new one carries both works.
    const data = await loadProjectData(projectUuid);
    expect(data?.rooms).toHaveLength(2);
    const copy = data?.rooms.find((r) => r.uuid === newRoomUuid);
    expect(copy?.name).toBe("Bathroom copy");
    const copyWorks = data?.works.filter((w) => w.roomUuids[0] === newRoomUuid) ?? [];
    expect(copyWorks).toHaveLength(2);
    expect(copyWorks.map((w) => w.calculator).sort()).toEqual(["PL", "TI"]);
    // Fresh ids and an empty recalc snapshot — recompute from own params.
    expect(copyWorks.every((w) => w.resultJson === null)).toBe(true);
    expect(copyWorks.every((w) => !works.some((src) => src.uuid === w.uuid))).toBe(true);

    // The template itself is untouched by the apply (no mutation).
    const after = await getRoomTemplate(templateId);
    expect(after).toEqual(before);
  });

  it("buildRoomFromTemplate does not mutate the template record (pure)", () => {
    const template = {
      uuid: "tpl-1",
      rev: 0,
      name: "T",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      unitSystem: "imperial" as const,
      works: [
        {
          workUuid: "tw-1",
          calculator: "PL" as const,
          params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "tw-1", adjustments: readAdjustments({}) },
          manualEdits: [],
          order: 0,
        },
      ],
    };
    const snapshot = structuredClone(template);
    const draft = buildRoomFromTemplate(template, "p1", 0, "New room", "imperial");
    expect(template).toEqual(snapshot);
    expect(draft.room.name).toBe("New room");
    // The stored params.workUuid is remapped to the fresh work id (repo contract).
    expect(draft.works[0]!.params["workUuid"]).toBe(draft.works[0]!.uuid);
    // The template's own params object was not modified in place.
    expect(template.works[0]!.params["workUuid"]).toBe("tw-1");
  });

  it("deletes a template permanently (no trash for templates)", async () => {
    const { room } = await seedRoomWithWorks();
    const works = await db.works.toArray();
    const templateId = await saveRoomAsTemplate(room, works, "Bathroom set");
    await deleteRoomTemplate(templateId);
    expect(await listRoomTemplates()).toHaveLength(0);
    expect(await getRoomTemplate(templateId)).toBeUndefined();
  });
});

describe("room templates: backup round-trip", () => {
  it("includes templates in export and restores them verbatim", async () => {
    const { room } = await seedRoomWithWorks();
    const works = await db.works.toArray();
    await saveRoomAsTemplate(room, works, "Bathroom set");

    const backup = await exportBackup();
    expect(backup.data.roomTemplates).toHaveLength(1);

    const json = backupToJson(backup);
    const restored = parseBackupJson(json);
    expect(restored.data.roomTemplates).toEqual(backup.data.roomTemplates);

    // Replace-import lands the templates in the (cleared) store.
    await importBackup(restored);
    const templates = await listRoomTemplates();
    expect(templates).toHaveLength(1);
    expect(templates[0]!.name).toBe("Bathroom set");
    expect(templates[0]!.workCount).toBe(2);
  });

  it("imports a pre-v4 backup without templates as an empty template store", async () => {
    const json = JSON.stringify({
      schemaVersion: 1,
      exportedAt: "2026-06-01T00:00:00.000Z",
      data: { projects: [], rooms: [], works: [], priceList: [], settings: [] },
    });
    await importBackup(parseBackupJson(json));
    expect(await listRoomTemplates()).toHaveLength(0);
  });
});
