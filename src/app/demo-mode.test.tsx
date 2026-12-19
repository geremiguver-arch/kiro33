/**
 * Demo-build UI tests (v5 stage 1): the app behaves as the demo — banner,
 * project/room caps with the upsell dialog, PDF export buttons hidden,
 * backup and CSV controls hidden. The flag is stubbed BEFORE any app module
 * is imported, so the Dexie instance is built with the demo database name.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { enUS } from "../i18n";
import { DEFAULT_PLASTER_PARAMS } from "./model/workflow";
import type { RoomRecord } from "../data/db";

// App modules load inside beforeAll — after the env stubs below are in place.
let App!: (typeof import("./App"))["App"];
let ProjectsScreen!: (typeof import("./screens/ProjectsScreen"))["ProjectsScreen"];
let ProjectScreen!: (typeof import("./screens/ProjectScreen"))["ProjectScreen"];
let PdfScreen!: (typeof import("./screens/PdfScreen"))["PdfScreen"];
let SettingsScreen!: (typeof import("./screens/SettingsScreen"))["SettingsScreen"];
let PriceListScreen!: (typeof import("./screens/PriceListScreen"))["PriceListScreen"];
let ProcurementScreen!: (typeof import("./screens/ProcurementScreen"))["ProcurementScreen"];
let repo!: typeof import("../data/repo");
let dbModule!: typeof import("../data/db");

const BUY_URL = "https://smetamaster.payhip.com/";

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

beforeAll(async () => {
  vi.stubEnv("VITE_DEMO", "1");
  vi.stubEnv("VITE_BUY_URL", BUY_URL);
  ({ App } = await import("./App"));
  ({ ProjectsScreen } = await import("./screens/ProjectsScreen"));
  ({ ProjectScreen } = await import("./screens/ProjectScreen"));
  ({ PdfScreen } = await import("./screens/PdfScreen"));
  ({ SettingsScreen } = await import("./screens/SettingsScreen"));
  ({ PriceListScreen } = await import("./screens/PriceListScreen"));
  ({ ProcurementScreen } = await import("./screens/ProcurementScreen"));
  repo = await import("../data/repo");
  dbModule = await import("../data/db");
});

afterEach(() => {
  cleanup();
});

describe("demo build", () => {
  it("uses the demo database name", () => {
    expect(dbModule.db.name).toBe("smetamaster-demo");
  });

  it("shows the persistent banner with the purchase link", async () => {
    location.hash = "#/";
    await act(async () => {
      render(<App />);
    });
    expect(screen.getByText(enUS["demo.banner"])).toBeTruthy();
    const link = screen.getByRole("link", { name: enUS["demo.buy"] }) as HTMLAnchorElement;
    expect(link.href).toBe(BUY_URL);
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  });

  it("blocks the second project with the upsell dialog", async () => {
    await repo.createProject("First", "");
    render(<ProjectsScreen />);
    await screen.findByText("First");
    fireEvent.click(screen.getByRole("button", { name: enUS["projects.new"] }));
    await screen.findByText(enUS["demo.dialog"]);
    const link = screen.getByRole("link", { name: enUS["demo.buy"] }) as HTMLAnchorElement;
    expect(link.href).toBe(BUY_URL);
    const projects = await dbModule.db.projects.toArray();
    expect(projects).toHaveLength(1);
  });

  it("blocks the third room with the upsell dialog", async () => {
    const projectId = await repo.createProject("Rooms", "");
    await dbModule.db.rooms.bulkPut([room(projectId, "dr-1", 0), room(projectId, "dr-2", 1)]);
    render(<ProjectScreen projectId={projectId} />);
    await screen.findByText("Room 1");
    fireEvent.click(screen.getByRole("button", { name: enUS["project.addRoom"] }));
    await screen.findByText(enUS["demo.dialog"]);
    const rooms = await dbModule.db.rooms.where("projectUuid").equals(projectId).toArray();
    expect(rooms).toHaveLength(2);
  });

  it("hides PDF download, print and share", async () => {
    const projectId = await repo.createProject("Pdf", "");
    render(<PdfScreen projectId={projectId} />);
    await waitFor(() => expect(screen.queryByText(enUS["demo.pdfNote"])).toBeTruthy());
    expect(screen.queryByRole("button", { name: enUS["pdf.share"] })).toBeNull();
    expect(screen.queryByRole("button", { name: enUS["pdf.download"] })).toBeNull();
    expect(screen.queryByRole("button", { name: enUS["pdf.print"] })).toBeNull();
  });

  it("hides backup export and import", async () => {
    render(<SettingsScreen />);
    await screen.findByText(enUS["backup.title"]);
    expect(screen.queryByRole("button", { name: enUS["backup.export"] })).toBeNull();
    expect(screen.queryByRole("button", { name: enUS["backup.import"] })).toBeNull();
    expect(screen.getByText(enUS["demo.unavailable"])).toBeTruthy();
  });

  it("hides price CSV import and export", async () => {
    render(<PriceListScreen />);
    await screen.findAllByText(enUS["prices.title"]);
    expect(screen.queryByRole("button", { name: enUS["prices.import"] })).toBeNull();
    expect(screen.queryByRole("button", { name: enUS["prices.export"] })).toBeNull();
    expect(screen.getByText(enUS["demo.unavailable"])).toBeTruthy();
  });

  it("hides the purchase list CSV export", async () => {
    const projectId = await repo.createProject("Purchases", "");
    await repo.saveRoomWithWorks({
      room: room(projectId, "pr-room-1", 0),
      works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "pr-work-1" }, manualEdits: [], calculator: "PL", resultJson: null }],
    });
    render(<ProcurementScreen projectId={projectId} />);
    await screen.findAllByText(enUS["procurement.title"]);
    await waitFor(() => expect(screen.queryByText(enUS["procurement.empty"])).toBeNull());
    expect(screen.queryByRole("button", { name: enUS["prices.export"] })).toBeNull();
    expect(screen.getByText(enUS["demo.unavailable"])).toBeTruthy();
  });
});
