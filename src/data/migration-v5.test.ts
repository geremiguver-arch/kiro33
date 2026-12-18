/**
 * Dexie v4 → v5 migration (v3 stage 1): soft delete. Legacy records carry no
 * `deletedAt` — the upgrade adds no store shape and no upgrade pass, so the
 * seeded v4 data must read as alive with zero changes. Runs against
 * fake-indexeddb with a real v4 database opened BEFORE the app db module.
 */

import "fake-indexeddb/auto";
import Dexie from "dexie";
import { beforeAll, describe, expect, it } from "vitest";

const V4_STORES = {
  projects: "uuid, updatedAt, name",
  rooms: "uuid, projectUuid, order",
  works: "uuid, projectUuid, order, roomUuids",
  priceList: "id",
  settings: "key",
};

const V4_PROJECT = {
  uuid: "v4-project",
  rev: 0,
  name: "V4 house",
  address: null,
  clientName: null,
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
  region: "US",
  currency: "USD",
  unitSystem: "imperial",
  formatLocale: "en-US",
  locale: "en-US",
  taxType: "SALES_TAX",
  taxMode: "NONE",
  taxRatePct: null,
  regionProfileVersion: "1.0.0",
  status: "PRELIMINARY",
};

const V4_ROOM = {
  uuid: "v4-room",
  projectUuid: V4_PROJECT.uuid,
  rev: 0,
  name: "Room 1",
  order: 0,
  lengthFt: "12",
  widthFt: "10",
  heightFt: "8",
  panoramicWalls: [],
  openingGroups: [{ id: "g1", kind: "door", count: 1, widthIn: "36", heightIn: "80", wallId: "L1", confirmedOutsidePanorama: false }],
  comment: null,
};

async function seedV4Database(): Promise<void> {
  const v4 = new Dexie("smetamaster");
  v4.version(4).stores(V4_STORES);
  await v4.open();
  await v4.table("projects").put(V4_PROJECT);
  await v4.table("rooms").put(V4_ROOM);
  v4.close();
}

describe("Dexie v4 → v5 migration (v3)", () => {
  let db!: (typeof import("./db"))["db"];

  beforeAll(async () => {
    await seedV4Database();
    // Opened only now: the v5 upgrade runs over the seeded v4 data.
    ({ db } = await import("./db"));
  });

  it("reads legacy records as alive (no deletedAt)", async () => {
    const project = await db.projects.get(V4_PROJECT.uuid);
    expect(project?.deletedAt).toBeUndefined();
    const room = await db.rooms.get(V4_ROOM.uuid);
    expect(room?.deletedAt).toBeUndefined();
  });

  it("keeps the v4 data intact through the version bump", async () => {
    const room = await db.rooms.get(V4_ROOM.uuid);
    expect(room?.name).toBe("Room 1");
    expect(room?.openingGroups[0]?.confirmedOutsidePanorama).toBe(false);
    const project = await db.projects.get(V4_PROJECT.uuid);
    expect(project?.status).toBe("PRELIMINARY");
  });
});
