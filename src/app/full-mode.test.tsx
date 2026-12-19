/**
 * Full-build UI tests (v5 stage 1): without VITE_DEMO the app behaves
 * exactly as v4 — no banner, no caps, every control present, the original
 * database name.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { enUS } from "../i18n";
import { App } from "./App";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ProjectScreen } from "./screens/ProjectScreen";
import { PdfScreen } from "./screens/PdfScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { PriceListScreen } from "./screens/PriceListScreen";
import { ProcurementScreen } from "./screens/ProcurementScreen";
import { createProject, saveRoomWithWorks } from "../data/repo";
import { db, type RoomRecord } from "../data/db";
import { DEFAULT_PLASTER_PARAMS } from "./model/workflow";

vi.unstubAllEnvs();

function room(projectId: string, uuid: string, order: number): RoomRecord {
  return {
    uuid,
    projectUuid: projectId,
    rev: 0,
    name: `Room ${order + 1}`,
    order,
    lengthFt: "12",
    widthFt: "10",
    heightFt: "8",
    panoramicWalls: [],
    openingGroups: [],
    comment: null,
  };
}

afterEach(() => {
  cleanup();
});

describe("full build", () => {
  it("keeps the original database name", () => {
    expect(db.name).toBe("smetamaster");
  });

  it("renders no banner", async () => {
    location.hash = "#/";
    render(<App />);
    expect(screen.queryByText(enUS["demo.banner"])).toBeNull();
    expect(screen.queryByText(enUS["demo.unavailable"])).toBeNull();
  });

  it("allows more than one project — no dialog", async () => {
    await createProject("A", "");
    await createProject("B", "");
    render(<ProjectsScreen />);
    await screen.findByText("A");
    fireEvent.click(screen.getByRole("button", { name: enUS["projects.new"] }));
    // The creation form opens — no upsell dialog.
    await screen.findByPlaceholderText(enUS["projects.namePlaceholder"]);
    expect(screen.queryByText(enUS["demo.dialog"])).toBeNull();
  });

  it("allows a third room — no dialog", async () => {
    const projectId = await createProject("Rooms full", "");
    await db.rooms.bulkPut([room(projectId, "fr-1", 0), room(projectId, "fr-2", 1)]);
    render(<ProjectScreen projectId={projectId} />);
    await screen.findByText("Room 1");
    fireEvent.click(screen.getByRole("button", { name: enUS["project.addRoom"] }));
    await waitFor(async () => {
      const rooms = await db.rooms.where("projectUuid").equals(projectId).toArray();
      expect(rooms).toHaveLength(3);
    });
    expect(screen.queryByText(enUS["demo.dialog"])).toBeNull();
  });

  it("keeps PDF download, print and share", async () => {
    const projectId = await createProject("Pdf full", "");
    render(<PdfScreen projectId={projectId} />);
    // Buttons render immediately; the async effect only enables them.
    expect(screen.getByRole("button", { name: enUS["pdf.share"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: enUS["pdf.download"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: enUS["pdf.print"] })).toBeTruthy();
  });

  it("keeps backup export and import", async () => {
    render(<SettingsScreen />);
    await screen.findByText(enUS["backup.title"]);
    expect(screen.getByRole("button", { name: enUS["backup.export"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: enUS["backup.import"] })).toBeTruthy();
    expect(screen.queryByText(enUS["demo.unavailable"])).toBeNull();
  });

  it("keeps price CSV import and export", async () => {
    render(<PriceListScreen />);
    await screen.findAllByText(enUS["prices.title"]);
    expect(screen.getByRole("button", { name: enUS["prices.import"] })).toBeTruthy();
    expect(screen.getByRole("button", { name: enUS["prices.export"] })).toBeTruthy();
  });

  it("keeps the purchase list CSV export", async () => {
    const projectId = await createProject("Purchases full", "");
    await saveRoomWithWorks({
      room: room(projectId, "fr-room-1", 0),
      works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "fr-work-1" }, manualEdits: [], calculator: "PL", resultJson: null }],
    });
    render(<ProcurementScreen projectId={projectId} />);
    await screen.findAllByText(enUS["procurement.title"]);
    await waitFor(() => expect(screen.queryByText(enUS["procurement.empty"])).toBeNull());
    expect(screen.getByRole("button", { name: enUS["prices.export"] })).toBeTruthy();
  });
});
