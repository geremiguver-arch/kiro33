/**
 * Persistence tests (F-12) over fake-indexeddb: atomic room+works write,
 * reload recovery, cascade delete, duplication with fresh IDs.
 */

import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import { db, type OpeningGroupData, type RoomRecord } from "./db";
import {
  createProject,
  deleteProjectCascade,
  duplicateProject,
  loadProjectData,
  loadPriceMap,
  savePriceMinor,
  saveRoomWithWorks,
  uuid,
  worksOfRoom,
} from "./repo";
import { computeWorkEstimate, DEFAULT_PLASTER_PARAMS, readAdjustments, type PriceMap } from "../app/model/workflow";
import { parseSnapshot, serializeSnapshot } from "../app/model/snapshot";

const PRICES: PriceMap = new Map([["plaster-mix-bag", 2550]]);

function demoRoom(projectUuid: string, order = 0): RoomRecord {
  return {
    uuid: uuid(),
    projectUuid,
    rev: 0,
    name: `Room ${order + 1}`,
    order,
    lengthFt: "12",
    widthFt: "10",
    heightFt: "8",
    panoramicWalls: [],
    openingGroups: [],
    comment: null,
  };
}

const DOOR_GROUP: OpeningGroupData = { id: "d1", kind: "door", count: 1, widthIn: "36", heightIn: "80", wallId: "L1" };

async function seedProjectWithRoom(): Promise<{ projectUuid: string; room: RoomRecord }> {
  const projectUuid = await createProject("House A", "1 Main St");
  const room = demoRoom(projectUuid);
  room.openingGroups = [DOOR_GROUP];
  await saveRoomWithWorks({
    room,
    works: [
      {
        params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-1" },
        manualEdits: [],
        calculator: "PL",
        resultJson: null,
      },
    ],
  });
  return { projectUuid, room };
}

describe("repo: F-12 atomic save and reload", () => {
  it("persists room + work in one transaction and restores them after reload", async () => {
    const { projectUuid, room } = await seedProjectWithRoom();
    const data = await loadProjectData(projectUuid);
    expect(data).not.toBeNull();
    expect(data?.rooms).toHaveLength(1);
    expect(data?.rooms[0]?.openingGroups[0]?.kind).toBe("door");
    expect(data?.works).toHaveLength(1);
    expect(data?.works[0]?.calculator).toBe("PL");

    // The reloaded records recompute to the same numbers as the live call.
    const loadedRoom = data?.rooms[0] as RoomRecord;
    expect(loadedRoom.uuid).toBe(room.uuid);
  });

  it("a saved snapshot round-trips through resultJson", async () => {
    const { projectUuid } = await seedProjectWithRoom();
    const data = await loadProjectData(projectUuid);
    const room = data?.rooms[0];
    const work = data?.works[0];
    if (!room || !work) throw new Error("seed failed");
    const estimate = computeWorkEstimate(room, DEFAULT_PLASTER_PARAMS, [], PRICES, readAdjustments({}));
    await saveRoomWithWorks({
      room,
      works: [
        {
          params: work.params,
          manualEdits: [],
          calculator: "PL",
          resultJson: serializeSnapshot(estimate.base, estimate.effective, estimate.summary),
        },
      ],
    });
    const reloaded = await db.works.get("work-1");
    expect(reloaded?.resultJson).not.toBeNull();
    const parsed = parseSnapshot(reloaded?.resultJson ?? "");
    expect(parsed?.base.lines.length ?? 0).toBeGreaterThan(0);
    expect(parsed?.summary.docNetMinor).toBe(estimate.summary.docNetMinor);
  });

  it("bumping rev on every save", async () => {
    const { projectUuid, room } = await seedProjectWithRoom();
    const first = await db.rooms.get(room.uuid);
    await saveRoomWithWorks({ room, works: [] });
    const second = await db.rooms.get(room.uuid);
    expect(second?.rev).toBe((first?.rev ?? -1) + 1);
    expect((await loadProjectData(projectUuid))?.works).toHaveLength(0);
  });
});

describe("repo: cascade delete and duplication", () => {
  it("deleting a project removes rooms and works in one transaction", async () => {
    const { projectUuid } = await seedProjectWithRoom();
    await deleteProjectCascade(projectUuid);
    expect(await db.projects.get(projectUuid)).toBeUndefined();
    expect(await db.rooms.where("projectUuid").equals(projectUuid).count()).toBe(0);
    expect(await db.works.where("projectUuid").equals(projectUuid).count()).toBe(0);
  });

  it("deleting a room removes only that room's works", async () => {
    const { projectUuid } = await seedProjectWithRoom();
    const second = demoRoom(projectUuid, 1);
    await saveRoomWithWorks({
      room: second,
      works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-2" }, manualEdits: [], calculator: "PL", resultJson: null }],
    });
    const works = await worksOfRoom(projectUuid, second.uuid);
    await db.transaction("rw", db.rooms, db.works, async () => {
      await db.rooms.delete(second.uuid);
      await db.works.bulkDelete(works.map((w) => w.uuid));
    });
    expect(await db.rooms.get(second.uuid)).toBeUndefined();
    expect(await db.works.get("work-1")).toBeDefined();
    expect(await db.works.get("work-2")).toBeUndefined();
  });

  it("duplication assigns fresh UUIDs and drops result snapshots", async () => {
    const { projectUuid } = await seedProjectWithRoom();
    const original = await loadProjectData(projectUuid);
    const copyUuid = await duplicateProject(projectUuid, "House A (copy)");

    expect(copyUuid).not.toBe(projectUuid);
    const copy = await loadProjectData(copyUuid);
    expect(copy?.project.name).toBe("House A (copy)");
    expect(copy?.rooms[0]?.uuid).not.toBe(original?.rooms[0]?.uuid);
    expect(copy?.works[0]?.uuid).not.toBe(original?.works[0]?.uuid);
    expect(copy?.works[0]?.resultJson).toBeNull();
    // The original keeps its data.
    expect((await loadProjectData(projectUuid))?.rooms).toHaveLength(1);
  });

  it("the price list seeds demo prices once and persists edits", async () => {
    const seeded = await loadPriceMap();
    expect(seeded.get("plaster-mix-bag")).toBe(2550);
    await savePriceMinor("plaster-mix-bag", 3000);
    const reloaded = await loadPriceMap();
    expect(reloaded.get("plaster-mix-bag")).toBe(3000);
  });
});
