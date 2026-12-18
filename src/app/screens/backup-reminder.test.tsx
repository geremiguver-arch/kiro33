/**
 * Backup reminder surfaces (v4 stage 2, review finding: verify the reminder
 * actually shows). Two surfaces over the stored lastBackupExportAt:
 * - Settings: the "last export was N day(s) ago" line;
 * - Projects: the overdue banner at N ≥ 14 days (BACKUP_REMINDER_DAYS).
 * A fresh export (markBackupExported, exactly what the export handler calls)
 * must clear the banner.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../data/db";
import { markBackupExported } from "../../data/repo";
import { setUiLocale } from "../../i18n";
import { ProjectsScreen } from "./ProjectsScreen";
import { SettingsScreen } from "./SettingsScreen";

const DAY_MS = 24 * 60 * 60 * 1000;
const LAST_EXPORT_NEVER = "A backup has never been exported yet.";
const lastExportLine = (days: number): string => `Last backup export was ${days} day(s) ago.`;
const banner = (days: number | null): string =>
  days === null
    ? "No backup has been exported yet. Export a backup to keep your estimates safe."
    : `It has been ${days} day(s) since the last backup export. Export a backup to keep your estimates safe.`;

async function seedLastExport(daysAgo: number | null): Promise<void> {
  if (daysAgo !== null) await markBackupExported(new Date(Date.now() - daysAgo * DAY_MS));
}

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.settings.clear()]);
});

afterEach(() => {
  cleanup();
  setUiLocale("en-US");
});

describe("projects screen: backup reminder banner", () => {
  it("shows the overdue banner at N ≥ 14 days", async () => {
    await seedLastExport(15);
    render(<ProjectsScreen />);
    await screen.findByText("No projects yet"); // screen data loaded
    expect(screen.getByText(banner(15))).toBeTruthy();
  });

  it("shows no banner while the last export is fresh (N < 14)", async () => {
    await seedLastExport(2);
    render(<ProjectsScreen />);
    await screen.findByText("No projects yet");
    expect(screen.queryByText(banner(2))).toBeNull();
  });

  it("shows the banner when nothing was ever exported", async () => {
    render(<ProjectsScreen />);
    await screen.findByText("No projects yet");
    expect(screen.getByText(banner(null))).toBeTruthy();
  });

  it("a fresh export clears the banner", async () => {
    await seedLastExport(15);
    const first = render(<ProjectsScreen />);
    await screen.findByText("No projects yet");
    expect(screen.getByText(banner(15))).toBeTruthy();
    first.unmount();

    // The export handler marks the successful export; a fresh render shows
    // the banner is gone.
    await markBackupExported();
    render(<ProjectsScreen />);
    await waitFor(() => expect(screen.queryByText(banner(0))).toBeNull());
    expect(screen.queryByText(banner(15))).toBeNull();
  });
});

describe("settings screen: last-export line", () => {
  it("shows 'N day(s) ago' after an export", async () => {
    await seedLastExport(9);
    render(<SettingsScreen />);
    expect(await screen.findByText(lastExportLine(9))).toBeTruthy();
  });

  it("shows the never-exported line when no export is stored", async () => {
    render(<SettingsScreen />);
    expect(await screen.findByText(LAST_EXPORT_NEVER)).toBeTruthy();
  });
});
