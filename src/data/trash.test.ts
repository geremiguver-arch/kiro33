/**
 * Trash (v3 stage 1): soft delete of projects and rooms with the full
 * cascade kept restorable, hiding from lists/backups, restore and the
 * 30-day auto-purge. Runs over fake-indexeddb like the other repo tests.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db, type RoomRecord } from "./db";
import {
  createProject,
  deleteProjectCascade,
  duplicateProject,
  listTrash,
  loadLastSeenAt,
  loadProjectData,
  markSeen,
  purgeExpiredTrash,
  restoreProject,
  restoreRoom,
  saveRoomWithWorks,
  trashProject,
  trashRoom,
  TRASH_RETENTION_DAYS,
  uuid,
  worksOfRoom,
} from "./repo";
import { DEFAULT_PLASTER_PARAMS } from "../app/model/workflow";
import { exportBackup } from "./backup";

async function seedProjectWithRooms(): Promise<{ projectUuid: string; roomA: RoomRecord; roomB: RoomRecord }> {
  const projectUuid = await createProject("House A", null);
  const mkRoom = (order: number): RoomRecord => ({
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
  });
  const roomA = mkRoom(0);
  const roomB = mkRoom(1);
  await saveRoomWithWorks({
    room: roomA,
    works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "work-a" }, manualEdits: [], calculator: "PL", resultJson: null }],
  });
  await saveRoomWithWorks({ room: roomB, works: [] });
  return { projectUuid, roomA, roomB };
}

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.settings.clear()]);
});

describe("trash: soft delete and restore (project)", () => {
  it("trashing keeps the whole cascade and hides it from lists and loads", async () => {
    const { projectUuid, roomA } = await seedProjectWithRooms();
    await trashProject(projectUuid);

    // The records are still in the database, marked deletedAt.
    const project = await db.projects.get(projectUuid);
    expect(project?.deletedAt).toBeTypeOf("string");
    expect((await db.rooms.get(roomA.uuid))?.deletedAt).toBeTypeOf("string");
    expect((await db.works.get("work-a"))?.deletedAt).toBeTypeOf("string");

    // But invisible to the app: load, trash listing.
    const loaded = await loadProjectData(projectUuid);
    expect(loaded?.rooms).toHaveLength(0);
    expect(loaded?.works).toHaveLength(0);
    const trash = await listTrash();
    expect(trash).toHaveLength(1);
    expect(trash[0]).toMatchObject({ kind: "project", uuid: projectUuid, name: "House A" });
  });

  it("restoring a project brings back rooms and works exactly", async () => {
    const { projectUuid, roomA, roomB } = await seedProjectWithRooms();
    await trashProject(projectUuid);
    await restoreProject(projectUuid);

    const loaded = await loadProjectData(projectUuid);
    expect(loaded?.rooms.map((r) => r.uuid)).toEqual([roomA.uuid, roomB.uuid]);
    expect(loaded?.works.map((w) => w.uuid)).toEqual(["work-a"]);
    expect((await db.projects.get(projectUuid))?.deletedAt).toBeUndefined();
    expect((await db.rooms.get(roomA.uuid))?.deletedAt).toBeUndefined();
    expect((await db.works.get("work-a"))?.deletedAt).toBeUndefined();
    expect(await listTrash()).toHaveLength(0);
  });

  it("trashed projects never reach a backup export", async () => {
    const { projectUuid, roomA } = await seedProjectWithRooms();
    await trashProject(projectUuid);
    const backup = await exportBackup();
    expect(backup.data.projects.map((p) => p.uuid)).not.toContain(projectUuid);
    expect(backup.data.rooms.map((r) => r.uuid)).not.toContain(roomA.uuid);
    expect(backup.data.works.map((w) => w.uuid)).not.toContain("work-a");
    // The alive part still exports (fresh app has defaults in priceList/settings).
    const other = await createProject("Kept", null);
    const backup2 = await exportBackup();
    expect(backup2.data.projects.map((p) => p.uuid)).toContain(other);
    expect(backup2.data.projects.map((p) => p.uuid)).not.toContain(projectUuid);
  });
});

describe("trash: soft delete and restore (room)", () => {
  it("trashing one room keeps its works and hides only that room", async () => {
    const { projectUuid, roomA } = await seedProjectWithRooms();
    await trashRoom(projectUuid, roomA.uuid);

    const loaded = await loadProjectData(projectUuid);
    expect(loaded?.rooms).toHaveLength(1); // roomB stays
    expect(loaded?.works).toHaveLength(0); // work-a belonged to roomA
    expect(await worksOfRoom(projectUuid, roomA.uuid)).toHaveLength(0);

    const trash = await listTrash();
    expect(trash).toHaveLength(1);
    expect(trash[0]).toMatchObject({ kind: "room", uuid: roomA.uuid, projectUuid });
  });

  it("restoring one room brings back its works", async () => {
    const { projectUuid, roomA, roomB } = await seedProjectWithRooms();
    await trashRoom(projectUuid, roomA.uuid);
    await restoreRoom(projectUuid, roomA.uuid);

    const loaded = await loadProjectData(projectUuid);
    expect(loaded?.rooms.map((r) => r.uuid)).toEqual([roomA.uuid, roomB.uuid]);
    expect(loaded?.works.map((w) => w.uuid)).toEqual(["work-a"]);
    expect(await listTrash()).toHaveLength(0);
  });

  it("a trashed room is not duplicated into a project copy", async () => {
    const { projectUuid } = await seedProjectWithRooms();
    const [roomA] = await db.rooms.where("projectUuid").equals(projectUuid).sortBy("order");
    if (!roomA) throw new Error("seed failed");
    await trashRoom(projectUuid, roomA.uuid);
    const copyId = await duplicateProject(projectUuid, "Copy");
    const copy = await loadProjectData(copyId);
    // The copy carries only the surviving room, under a fresh identity.
    expect(copy?.rooms).toHaveLength(1);
    expect(copy?.rooms[0]?.uuid).not.toBe(roomA.uuid);
    expect(copy?.rooms[0]?.name).toBe("Room 2");
  });
});

describe("trash: auto-purge after 30 days", () => {
  it("hard-deletes only expired items, cascading rooms and works", async () => {
    const { projectUuid, roomA } = await seedProjectWithRooms();
    const freshUuid = await createProject("Fresh", null);

    await trashProject(projectUuid);
    // Backdate the deletion beyond the retention window.
    const old = new Date(Date.now() - (TRASH_RETENTION_DAYS + 1) * 24 * 60 * 60 * 1000).toISOString();
    await db.projects.update(projectUuid, { deletedAt: old });
    await db.rooms.update(roomA.uuid, { deletedAt: old });
    await db.works.update("work-a", { deletedAt: old });

    const purged = await purgeExpiredTrash();
    expect(purged).toBe(1);
    expect(await db.projects.get(projectUuid)).toBeUndefined();
    expect(await db.rooms.get(roomA.uuid)).toBeUndefined();
    expect(await db.works.get("work-a")).toBeUndefined();
    // Alive items are untouched and never land in the trash.
    expect((await db.projects.get(freshUuid))?.deletedAt).toBeUndefined();
    expect(await listTrash()).toHaveLength(0);
  });

  it("keeps individually expired rooms of an alive project until their own purge", async () => {
    const { projectUuid, roomA } = await seedProjectWithRooms();
    await trashRoom(projectUuid, roomA.uuid);
    // Room expired, project alive → the room is purged with its works.
    const old = new Date(Date.now() - (TRASH_RETENTION_DAYS + 5) * 24 * 60 * 60 * 1000).toISOString();
    await db.rooms.update(roomA.uuid, { deletedAt: old });
    await db.works.update("work-a", { deletedAt: old });

    const purged = await purgeExpiredTrash();
    expect(purged).toBe(1);
    expect(await db.rooms.get(roomA.uuid)).toBeUndefined();
    expect(await db.works.get("work-a")).toBeUndefined();
    expect((await db.projects.get(projectUuid))?.deletedAt).toBeUndefined();
  });

  it("a hard delete (delete forever) removes everything at once", async () => {
    const { projectUuid, roomA } = await seedProjectWithRooms();
    await trashProject(projectUuid);
    await deleteProjectCascade(projectUuid);
    expect(await db.projects.get(projectUuid)).toBeUndefined();
    expect(await db.rooms.get(roomA.uuid)).toBeUndefined();
    expect(await db.works.get("work-a")).toBeUndefined();
    expect(await listTrash()).toHaveLength(0);
  });
});

describe("trash: clock-jump protection (v4)", () => {
  const DAY_MS = 24 * 60 * 60 * 1000;

  async function seedExpiredProject(): Promise<void> {
    const { projectUuid, roomA } = await seedProjectWithRooms();
    await trashProject(projectUuid);
    // Backdate the deletion beyond the retention window.
    const old = new Date(Date.now() - (TRASH_RETENTION_DAYS + 1) * DAY_MS).toISOString();
    await db.projects.update(projectUuid, { deletedAt: old });
    await db.rooms.update(roomA.uuid, { deletedAt: old });
    await db.works.update("work-a", { deletedAt: old });
  }

  it("a backward clock jump defers the purge until the clock catches up", async () => {
    await seedExpiredProject();
    // The device was last seen a day in the future — the wall clock has
    // since been moved back, so the sweep must not trust its now().
    await markSeen(new Date(Date.now() + DAY_MS));

    const purged = await purgeExpiredTrash();
    expect(purged).toBe(0);
    expect(await listTrash()).toHaveLength(1);

    // The clock catches up with the watermark: the sweep runs normally.
    expect(await purgeExpiredTrash(new Date(Date.now() + DAY_MS + 60_000))).toBe(1);
    expect(await db.projects.get((await listTrash())[0]?.uuid ?? "none")).toBeUndefined();
    expect(await listTrash()).toHaveLength(0);
  });

  it("a future-dated deletion stamp is never purged while it lies ahead", async () => {
    const { projectUuid } = await seedProjectWithRooms();
    await trashProject(projectUuid);
    // Clock was set ahead when the record was trashed: deletedAt sits in
    // the future relative to the purge instant.
    const future = new Date(Date.now() + 90 * DAY_MS).toISOString();
    await db.projects.update(projectUuid, { deletedAt: future });
    await markSeen();

    const purged = await purgeExpiredTrash();
    expect(purged).toBe(0);
    expect(await db.projects.get(projectUuid)).toBeDefined();
    expect(await listTrash()).toHaveLength(1);
  });

  it("markSeen never lowers the watermark on a backward jump", async () => {
    const ahead = new Date(Date.now() + DAY_MS);
    await markSeen(ahead);
    await markSeen(new Date(0)); // clock yanked far back
    await markSeen(new Date()); // clock still behind the watermark
    const lastSeen = await loadLastSeenAt();
    expect(lastSeen).not.toBeNull();
    expect(new Date(lastSeen!).getTime()).toBe(ahead.getTime());
  });

  it("markSeen advances the watermark when the clock moves forward", async () => {
    const instant = new Date(Date.now() + DAY_MS);
    await markSeen(new Date(0));
    await markSeen(instant);
    const lastSeen = await loadLastSeenAt();
    expect(new Date(lastSeen!).getTime()).toBe(instant.getTime());
  });
});
