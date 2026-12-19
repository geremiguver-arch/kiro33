/**
 * Quick estimate (v7 stage A, first-minute path): one tap creates a project
 * named "Estimate <date>" in the UI language and lands the user straight in
 * the room input. No forms first — address/client/region/tax stay optional
 * (they surface at the project screen and before the PDF; stage B moves
 * them later still). The first-run welcome flag lives in localStorage —
 * the Dexie schema is untouched.
 */

import { t } from "../i18n";
import { createProject, uuid } from "../data/repo";
import { DEMO_LIMITS, isDemoMode } from "../demo";

const WELCOME_SEEN_KEY = "smetamaster.welcomeSeen";

/** True only before the user has completed the first-run welcome. */
export function welcomePending(): boolean {
  try {
    return localStorage.getItem(WELCOME_SEEN_KEY) === null;
  } catch {
    // localStorage can be unavailable (private mode); show the welcome —
    // completing it is best-effort, never blocking.
    return true;
  }
}

/** Marks the first-run welcome as done; best-effort, never throws. */
export function markWelcomeSeen(): void {
  try {
    localStorage.setItem(WELCOME_SEEN_KEY, "1");
  } catch {
    // Storage unavailable: the welcome simply shows again next launch.
  }
}

/** "Estimate <date>" in the active UI locale, e.g. "Смета 19.12.2026". */
export function quickEstimateName(now: Date = new Date()): string {
  const date = now.toLocaleDateString(undefined, { day: "numeric", month: "numeric", year: "numeric" });
  return t("quick.estimateName", { date });
}

/**
 * The demo caps projects like any other creation path: past the cap this
 * returns null and the caller opens the existing upsell dialog — the limit
 * behavior is unchanged.
 */
export async function quickEstimate(): Promise<string | null> {
  if (isDemoMode()) {
    const { db } = await import("../data/db");
    const live = (await db.projects.toArray()).filter((p) => p.deletedAt === undefined).length;
    if (live >= DEMO_LIMITS.maxProjects) return null;
  }
  return createProject(quickEstimateName(), null);
}

export interface QuickEstimateTarget {
  readonly projectId: string;
  readonly roomId: string;
}

/**
 * Quick estimate with the first room pre-created: the tap lands the user
 * straight in the room dimension input — no forms first. Room defaults copy
 * the project screen's regional quick entry (imperial 12×10×8 ft, metric
 * 5×4×2.7 m). Returns null past the demo cap (the caller shows the upsell).
 */
export async function quickEstimateWithRoom(): Promise<QuickEstimateTarget | null> {
  const projectId = await quickEstimate();
  if (projectId === null) return null;
  const { db } = await import("../data/db");
  const project = await db.projects.get(projectId);
  if (!project) return null;
  const metric = project.unitSystem === "metric";
  const roomUuid = uuid();
  await db.rooms.put({
    uuid: roomUuid,
    projectUuid: projectId,
    rev: 0,
    name: t("room.name"),
    order: 0,
    lengthFt: "12",
    widthFt: "10",
    heightFt: "8",
    ...(metric ? { lengthM: "5", widthM: "4", heightM: "2.7" } : {}),
    panoramicWalls: [],
    openingGroups: [],
    comment: null,
  });
  return { projectId, roomId: roomUuid };
}
