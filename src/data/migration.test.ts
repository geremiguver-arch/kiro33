/**
 * Dexie v3 → v4 migration (v2.3.4): a legacy database (pre-GEO-02 flag, no
 * project status) upgrades in place — opening groups get the explicit
 * `confirmedOutsidePanorama` (false), projects get `status: "PRELIMINARY"`.
 * Runs against fake-indexeddb with a real v3 database seeded BEFORE the app
 * db module opens, so the upgrade path executes exactly as on a device.
 */

import "fake-indexeddb/auto";
import Dexie from "dexie";
import { beforeAll, describe, expect, it } from "vitest";

const LEGACY_PROJECT = {
  uuid: "legacy-project",
  rev: 0,
  name: "Legacy house",
  address: null,
  clientName: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  region: "US",
  currency: "USD",
  unitSystem: "imperial",
  formatLocale: "en-US",
  locale: "en-US",
  taxType: "SALES_TAX",
  taxMode: "NONE",
  taxRatePct: null,
  regionProfileVersion: "1.0.0",
  // No `status` field — pre-v2.3.4 shape.
};

const LEGACY_ROOM = {
  uuid: "legacy-room",
  projectUuid: LEGACY_PROJECT.uuid,
  rev: 0,
  name: "Room 1",
  order: 0,
  lengthFt: "12",
  widthFt: "10",
  heightFt: "8",
  panoramicWalls: ["L1"],
  // No `confirmedOutsidePanorama` field — pre-v2.3.4 shape.
  openingGroups: [{ id: "g1", kind: "door", count: 1, widthIn: "36", heightIn: "80", wallId: null }],
  comment: null,
};

const V3_STORES = {
  projects: "uuid, updatedAt, name",
  rooms: "uuid, projectUuid, order",
  works: "uuid, projectUuid, order, roomUuids",
  priceList: "id",
  settings: "key",
};

async function seedLegacyV3Database(): Promise<void> {
  const v3 = new Dexie("smetamaster");
  v3.version(3).stores(V3_STORES);
  await v3.open();
  await v3.table("projects").put(LEGACY_PROJECT);
  await v3.table("rooms").put(LEGACY_ROOM);
  v3.close();
}

describe("Dexie v3 → v4 migration (v2.3.4)", () => {
  let db!: (typeof import("./db"))["db"];

  beforeAll(async () => {
    await seedLegacyV3Database();
    // Opened only now: the v4 upgrade runs over the seeded v3 data.
    ({ db } = await import("./db"));
  });

  it("backfills the project status as PRELIMINARY", async () => {
    const project = await db.projects.get(LEGACY_PROJECT.uuid);
    expect(project?.status).toBe("PRELIMINARY");
  });

  it("backfills opening group confirmations as false", async () => {
    const room = await db.rooms.get(LEGACY_ROOM.uuid);
    expect(room?.openingGroups[0]?.confirmedOutsidePanorama).toBe(false);
  });

  it("keeps the legacy data intact", async () => {
    const room = await db.rooms.get(LEGACY_ROOM.uuid);
    expect(room?.name).toBe("Room 1");
    expect(room?.openingGroups[0]?.kind).toBe("door");
    expect(room?.panoramicWalls).toEqual(["L1"]);
  });
});
