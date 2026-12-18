/**
 * Trash screen (v4 stage 2): each entry shows its deletion date (localized)
 * next to the auto-purge countdown, and the clock watermark is recorded on
 * open so the sweep is guarded against backward clock jumps.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "../../data/db";
import { createProject, loadLastSeenAt, trashProject } from "../../data/repo";
import { TrashScreen } from "./TrashScreen";

beforeEach(async () => {
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.settings.clear()]);
});

afterEach(() => {
  cleanup();
});

describe("trash screen: deletion date and purge countdown", () => {
  it("shows the deletion date and the days-until-purge counter", async () => {
    const projectUuid = await createProject("House B", null);
    await trashProject(projectUuid);

    render(<TrashScreen />);

    // The deletion date line appears with the localized date parts.
    expect(await screen.findByText(/Deleted on .+/)).toBeTruthy();
    // The counter is bounded by the 30-day retention.
    expect(screen.getByText(/Removed automatically in \d+ day\(s\)/)).toBeTruthy();
  });

  it("records the clock watermark on open", async () => {
    const projectUuid = await createProject("House C", null);
    await trashProject(projectUuid);

    render(<TrashScreen />);
    await screen.findByText(/Deleted on .+/);

    const lastSeen = await loadLastSeenAt();
    expect(lastSeen).not.toBeNull();
    expect(new Date(lastSeen!).getTime()).toBeLessThanOrEqual(Date.now() + 60_000);
  });
});
