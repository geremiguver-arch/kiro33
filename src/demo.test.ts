/**
 * Demo-switch unit tests (v5 stage 1): the flag, the database names and the
 * purchase URL — all read through vi.stubEnv, since every function in
 * src/demo.ts reads the build environment at call time.
 */

import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("demo switch", () => {
  it("full build: flag off, full database name, no limits change", async () => {
    const demo = await import("./demo");
    expect(demo.isDemoMode()).toBe(false);
    expect(demo.dbName()).toBe("smetamaster");
    expect(demo.dbName()).toBe(demo.FULL_DB_NAME);
    expect(demo.DEMO_LIMITS).toEqual({ maxProjects: 1, maxRoomsPerProject: 2 });
  });

  it("demo build: VITE_DEMO=1 flips the flag and the database name", async () => {
    vi.stubEnv("VITE_DEMO", "1");
    const demo = await import("./demo");
    expect(demo.isDemoMode()).toBe(true);
    expect(demo.dbName()).toBe("smetamaster-demo");
    expect(demo.dbName()).toBe(demo.DEMO_DB_NAME);
  });

  it("empty or non-1 VITE_DEMO values keep the full build", async () => {
    vi.stubEnv("VITE_DEMO", "");
    let demo = await import("./demo");
    expect(demo.isDemoMode()).toBe(false);
    vi.stubEnv("VITE_DEMO", "0");
    vi.resetModules();
    demo = await import("./demo");
    expect(demo.isDemoMode()).toBe(false);
  });

  it("the Dexie instance is created with the demo database name under the flag", async () => {
    vi.stubEnv("VITE_DEMO", "1");
    vi.resetModules();
    const { db } = await import("./data/db");
    expect(db.name).toBe("smetamaster-demo");
  });

  it("the Dexie instance keeps the full database name without the flag", async () => {
    const { db } = await import("./data/db");
    expect(db.name).toBe("smetamaster");
  });

  it("VITE_BUY_URL unset → null (no link is rendered); set → the URL passes through", async () => {
    const demo = await import("./demo");
    expect(demo.buyUrl()).toBeNull();
    vi.stubEnv("VITE_BUY_URL", "https://smetamaster.payhip.com/");
    expect(demo.buyUrl()).toBe("https://smetamaster.payhip.com/");
  });

  it("the owner's exact Payhip URL passes through verbatim (v5.1 repackage)", async () => {
    vi.stubEnv("VITE_BUY_URL", "https://payhip.com/b/jhFx3");
    const demo = await import("./demo");
    expect(demo.buyUrl()).toBe("https://payhip.com/b/jhFx3");
  });
});
