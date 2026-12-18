/**
 * Persistent storage (v3 stage 1, data safety): the app is device-only, so a
 * browser that evicts IndexedDB (Safari after ~7 days of non-use, Chrome
 * under storage pressure) silently destroys the contractor's estimates.
 * `navigator.storage.persist()` opts the origin out of best-effort eviction.
 *
 * The request is issued ONCE — at the first project save — and the fact of
 * the request is kept in the settings store, so a denied request is never
 * nagged about again (the status stays visible in Settings). Every call is
 * best-effort: this module never throws, a missing or failing StorageManager
 * only degrades the reported status.
 */

import { db } from "./db";

/** Settings key recording that persist() was already requested. */
export const PERSIST_REQUESTED_KEY = "storagePersistRequested";

export interface StoragePersistOutcome {
  /** true when this call actually issued persist() (the first request). */
  readonly requested: boolean;
  /** The persisted flag after the call; null when the API is unavailable. */
  readonly persisted: boolean | null;
}

export interface StorageEstimateStatus {
  /** false when the StorageManager (persisted/estimate) is unavailable. */
  readonly supported: boolean;
  readonly persisted: boolean | null;
  readonly usageBytes: number | null;
  readonly quotaBytes: number | null;
}

/** Injectable storage surface; the default resolves from navigator (edge I/O). */
export type PersistStorage = {
  persist: () => Promise<boolean>;
  persisted: () => Promise<boolean>;
  estimate: () => Promise<{ usage?: number; quota?: number }>;
};

function defaultStorage(): PersistStorage | null {
  if (typeof navigator === "undefined") return null;
  const storage: unknown = navigator.storage;
  if (
    typeof storage !== "object" ||
    storage === null ||
    typeof (storage as PersistStorage).persist !== "function" ||
    typeof (storage as PersistStorage).persisted !== "function" ||
    typeof (storage as PersistStorage).estimate !== "function"
  ) {
    return null;
  }
  return storage as PersistStorage;
}

/**
 * Requests persistent storage on the first call (recorded in the settings
 * store) and reports the resulting persisted flag. Later calls only read
 * the current flag. Never throws.
 */
export async function ensurePersistentStorage(
  storage: PersistStorage | null = defaultStorage(),
): Promise<StoragePersistOutcome> {
  try {
    const already = await db.settings.get(PERSIST_REQUESTED_KEY);
    if (already !== undefined) {
      return { requested: false, persisted: await currentPersisted(storage) };
    }
    // Record the fact of the request BEFORE asking: a crash mid-request must
    // not turn the first save into a re-prompting loop.
    await db.settings.put({ key: PERSIST_REQUESTED_KEY, value: { requestedAt: new Date().toISOString() }, updatedAt: new Date().toISOString() });
    if (storage === null) return { requested: true, persisted: null };
    try {
      return { requested: true, persisted: await storage.persist() };
    } catch {
      // A denied/broken StorageManager is a graceful "not persisted", not a crash.
      return { requested: true, persisted: false };
    }
  } catch {
    // Best-effort by contract: a persist failure must never block a save.
    return { requested: false, persisted: null };
  }
}

async function currentPersisted(storage: PersistStorage | null): Promise<boolean | null> {
  if (storage === null) return null;
  try {
    return await storage.persisted();
  } catch {
    return null;
  }
}

/** Reads the persisted flag plus the usage/quota estimate for Settings. */
export async function readStorageStatus(storage: PersistStorage | null = defaultStorage()): Promise<StorageEstimateStatus> {
  const persisted = await currentPersisted(storage);
  if (storage === null || persisted === null) {
    return { supported: false, persisted: null, usageBytes: null, quotaBytes: null };
  }
  try {
    const estimate = await storage.estimate();
    return {
      supported: true,
      persisted,
      usageBytes: typeof estimate.usage === "number" ? estimate.usage : null,
      quotaBytes: typeof estimate.quota === "number" ? estimate.quota : null,
    };
  } catch {
    return { supported: true, persisted, usageBytes: null, quotaBytes: null };
  }
}
