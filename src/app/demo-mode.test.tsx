/**
 * Demo-build UI tests (v5 stage 1): the app behaves as the demo — banner,
 * project/room caps with the upsell dialog, PDF export buttons hidden,
 * backup and CSV controls hidden. The flag is stubbed BEFORE any app module
 * is imported, so the Dexie instance is built with the demo database name.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { enUS } from "../i18n";
import { DEFAULT_PLASTER_PARAMS } from "./model/workflow";
import { pageTextStreams } from "./test-page-streams";
import type { RoomRecord } from "../data/db";

// App modules load inside beforeAll — after the env stubs below are in place.
let App!: (typeof import("./App"))["App"];
let ProjectsScreen!: (typeof import("./screens/ProjectsScreen"))["ProjectsScreen"];
let ProjectScreen!: (typeof import("./screens/ProjectScreen"))["ProjectScreen"];
let PdfScreen!: (typeof import("./screens/PdfScreen"))["PdfScreen"];
let ResultScreen!: (typeof import("./screens/ResultScreen"))["ResultScreen"];
let buildRoomPdfBytes!: (typeof import("./screens/ResultScreen"))["buildRoomPdfBytes"];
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
  ({ ResultScreen, buildRoomPdfBytes } = await import("./screens/ResultScreen"));
  ({ SettingsScreen } = await import("./screens/SettingsScreen"));
  ({ PriceListScreen } = await import("./screens/PriceListScreen"));
  ({ ProcurementScreen } = await import("./screens/ProcurementScreen"));
  repo = await import("../data/repo");
  dbModule = await import("../data/db");
});

afterEach(() => {
  cleanup();
});

/** Serves the real bundled Noto faces for the PDF renderer inside jsdom. */
function stubFontFetch(): void {
  const realFetch = globalThis.fetch.bind(globalThis);
  vi.stubGlobal("fetch", async (input: RequestInfo | URL): Promise<Response> => {
    const path = new URL(String(input), "https://localhost").pathname;
    if (path === "/fonts/NotoSans-Regular.ttf" || path === "/fonts/NotoSans-Bold.ttf") {
      return new Response(readFileSync(join(process.cwd(), "public", path)));
    }
    return realFetch(input as RequestInfo);
  });
}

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

  it("blocks duplication past the project cap with the upsell dialog", async () => {
    const projectId = await repo.createProject("Only demo", "");
    render(<ProjectScreen projectId={projectId} />);
    await screen.findByRole("button", { name: enUS["common.duplicate"] });
    // Other tests of this file already seeded projects — the cap is reached,
    // so the dialog must open and the count must stay unchanged.
    const before = await dbModule.db.projects.count();
    expect(before).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole("button", { name: enUS["common.duplicate"] }));
    await screen.findByText(enUS["demo.dialog"]);
    const link = screen.getByRole("link", { name: enUS["demo.buy"] }) as HTMLAnchorElement;
    expect(link.href).toBe(BUY_URL);
    expect(await dbModule.db.projects.count()).toBe(before);
  });

  it("hides the room result share and download buttons", async () => {
    const projectId = await repo.createProject("Result demo", "");
    await repo.saveRoomWithWorks({
      room: room(projectId, "res-room-1", 0),
      works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "res-work-1" }, manualEdits: [], calculator: "PL", resultJson: null }],
    });
    render(<ResultScreen projectId={projectId} roomId="res-room-1" />);
    await screen.findByText(enUS["demo.pdfNote"]);
    expect(screen.queryByRole("button", { name: enUS["pdf.share"] })).toBeNull();
    expect(screen.queryByRole("button", { name: enUS["pdf.download"] })).toBeNull();
  });

  it("watermarks the room result PDF bytes", async () => {
    stubFontFetch();
    try {
      const projectId = await repo.createProject("Result bytes demo", "");
      await repo.saveRoomWithWorks({
        room: room(projectId, "res-bytes-1", 0),
        works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "res-bytes-work-1" }, manualEdits: [], calculator: "PL", resultJson: null }],
      });
      const [projectRecord, roomRecord] = await Promise.all([
        dbModule.db.projects.get(projectId),
        dbModule.db.rooms.get("res-bytes-1"),
      ]);
      if (!projectRecord || !roomRecord) throw new Error("seed records missing");
      const works = await repo.worksOfRoom(projectId, "res-bytes-1");
      const prices = await repo.loadPriceMap();
      // The exact bytes the share/download buttons hand out (v5.1).
      const bytes = await buildRoomPdfBytes(projectRecord, roomRecord, works, prices);
      const pages = await pageTextStreams(bytes);
      expect(pages.length).toBeGreaterThanOrEqual(1);
      for (const text of pages) expect(text).toContain("DEMO");
    } finally {
      vi.unstubAllGlobals();
    }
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

  it("points the banner and upsell buy links at the owner's exact Payhip URL (v5.1 repackage)", async () => {
    // buyUrl() is read at render time, so the owner URL can be stubbed here
    // without re-importing the modules built in beforeAll.
    vi.stubEnv("VITE_BUY_URL", "https://payhip.com/b/jhFx3");
    location.hash = "#/";
    await act(async () => {
      render(<App />);
    });
    const bannerLink = screen.getByRole("link", { name: enUS["demo.buy"] }) as HTMLAnchorElement;
    expect(bannerLink.href).toBe("https://payhip.com/b/jhFx3");
    cleanup();
    // The limit dialog (upsell) carries the same URL.
    render(<ProjectsScreen />);
    await screen.findByText("First");
    fireEvent.click(screen.getByRole("button", { name: enUS["projects.new"] }));
    await screen.findByText(enUS["demo.dialog"]);
    const dialogLink = screen.getByRole("link", { name: enUS["demo.buy"] }) as HTMLAnchorElement;
    expect(dialogLink.href).toBe("https://payhip.com/b/jhFx3");
    vi.unstubAllEnvs();
  });
});
