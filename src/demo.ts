/**
 * Demo-mode switch (v5 stage 1): ONE module owns every demo constant —
 * the build flag, the limits, the database names and the purchase URL.
 * Two builds ship from the same code: VITE_DEMO=1 produces the demo
 * (Payhip-sold upsell), no flag produces the full v4 behavior — no banner,
 * no limits, nothing.
 *
 * Lives at src/ (not src/app/) because src/data/db.ts needs the database
 * name: a src/app import from src/data would invert the layering.
 *
 * Everything reads the build environment at call time, so tests can stub
 * it (vi.stubEnv) instead of re-evaluating modules; the only fixed-at-
 * import value is the Dexie instance in db.ts, which is what the two
 * separate databases require.
 */

/**
 * The demo limits (v7 stage B): the single constant every demo gate reads.
 * The calculation core is free — one project with one room; every gate
 * beyond that (second room/project, exports, price list, procurement,
 * templates, backup) is a paywall trigger, not a silent block.
 */
export const DEMO_LIMITS = {
  maxProjects: 1,
  maxRoomsPerProject: 1,
} as const;

/** IndexedDB names: demo and full never mix data. Dexie migrations are shared. */
export const DEMO_DB_NAME = "smetamaster-demo";
export const FULL_DB_NAME = "smetamaster";

/** Narrowed read of a string build env var (unset or empty → undefined). */
function envVar(key: "VITE_DEMO" | "VITE_BUY_URL"): string | undefined {
  const value: unknown = import.meta.env[key];
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** True when the build was produced with VITE_DEMO=1. */
export function isDemoMode(): boolean {
  return envVar("VITE_DEMO") === "1";
}

/** The IndexedDB name for the active build. */
export function dbName(): string {
  return isDemoMode() ? DEMO_DB_NAME : FULL_DB_NAME;
}

/**
 * The purchase link (VITE_BUY_URL, the Payhip page). null when unset —
 * the buy button is then HIDDEN (never a dead link); the banner and the
 * upsell dialog still state the price in text.
 */
export function buyUrl(): string | null {
  return envVar("VITE_BUY_URL") ?? null;
}
