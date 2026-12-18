/**
 * Persistent storage (v3 stage 1): the persist() request is issued exactly
 * once — at the first project save — and the fact is recorded in the
 * settings store. The StorageManager is injected, so the test never touches
 * the real navigator.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "./db";
import { createProject } from "./repo";
import { ensurePersistentStorage, PERSIST_REQUESTED_KEY, readStorageStatus, type PersistStorage, type StorageEstimateStatus } from "./persist";

function fakeStorage(persistResult: boolean): { storage: PersistStorage; persist: ReturnType<typeof vi.fn<() => Promise<boolean>>> } {
  const persist = vi.fn<() => Promise<boolean>>(async () => persistResult);
  return {
    storage: {
      persist,
      persisted: vi.fn(async () => persistResult),
      estimate: vi.fn(async () => ({ usage: 1024 * 1024, quota: 100 * 1024 * 1024 })),
    },
    persist,
  };
}

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.settings.clear()]);
});

describe("persist: one-time request", () => {
  it("requests once at the first project save and records the fact", async () => {
    const { storage, persist } = fakeStorage(true);
    await createProject("First", null);
    // createProject calls ensurePersistentStorage() with the default (real)
    // storage; here we verify the settings fact it recorded.
    expect(await db.settings.get(PERSIST_REQUESTED_KEY)).toBeDefined();

    // A second explicit call must NOT re-request.
    const outcome = await ensurePersistentStorage(storage);
    expect(outcome.requested).toBe(false);
    expect(outcome.persisted).toBe(true);
    expect(persist).not.toHaveBeenCalled();
    expect(storage.persisted).toHaveBeenCalledTimes(1);
  });

  it("a denied request is also recorded and never re-issued", async () => {
    const { storage, persist } = fakeStorage(false);
    const first = await ensurePersistentStorage(storage);
    expect(first).toEqual({ requested: true, persisted: false });
    const second = await ensurePersistentStorage(storage);
    expect(second).toEqual({ requested: false, persisted: false });
    expect(persist).toHaveBeenCalledTimes(1);
  });

  it("a missing StorageManager degrades gracefully without throwing", async () => {
    const first = await ensurePersistentStorage(null);
    expect(first).toEqual({ requested: true, persisted: null });
    const second = await ensurePersistentStorage(null);
    expect(second).toEqual({ requested: false, persisted: null });
    expect(await db.settings.get(PERSIST_REQUESTED_KEY)).toBeDefined();
  });

  it("a failing storage API never throws and never blocks the request fact", async () => {
    const { storage, persist } = fakeStorage(true);
    persist.mockRejectedValue(new Error("SecurityError"));
    const outcome = await ensurePersistentStorage(storage);
    expect(outcome.persisted).toBe(false);
  });
});

describe("persist: storage status for Settings", () => {
  it("reports persisted flag and usage estimate", async () => {
    const { storage } = fakeStorage(true);
    const status = await readStorageStatus(storage);
    expect(status).toEqual<StorageEstimateStatus>({
      supported: true,
      persisted: true,
      usageBytes: 1024 * 1024,
      quotaBytes: 100 * 1024 * 1024,
    });
  });

  it("reports unsupported when the API is missing", async () => {
    expect(await readStorageStatus(null)).toEqual<StorageEstimateStatus>({
      supported: false,
      persisted: null,
      usageBytes: null,
      quotaBytes: null,
    });
  });
});
