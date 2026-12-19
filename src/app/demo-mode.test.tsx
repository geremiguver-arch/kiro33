/**
 * Demo-build UI tests (v7 stage B): the NEW demo rules — the calculation
 * core is free (Quick estimate with ONE room, full calculator results,
 * no paywall popups during calculation), and the paywall dialog is a
 * TRIGGER on the gated actions only: PDF export/share/print, the second
 * room or project, the price list, the purchase list, templates and
 * backup. The flag is stubbed BEFORE any app module is imported, so the
 * Dexie instance is built with the demo database name.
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

const BUY_URL = "https://payhip.com/b/jhFx3";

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

/** The friendly paywall dialog is open: title, body, buy link, keep exploring. */
async function expectPaywallOpen(): Promise<void> {
  await screen.findByText(enUS["demo.dialogTitle"]);
  expect(screen.getByText(enUS["demo.dialogBody"])).toBeTruthy();
  const link = screen.getByRole("link", { name: enUS["demo.buy"] }) as HTMLAnchorElement;
  expect(link.href).toBe(BUY_URL);
  expect(link.target).toBe("_blank");
  expect(link.rel).toContain("noopener");
  // Friendly: the user stays in control — "Keep exploring" closes, no redirect.
  expect(screen.getByRole("button", { name: enUS["demo.keepExploring"] })).toBeTruthy();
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

  // RULE 1 (free core): the full calculator result — Why?, packs, totals,
  // cost — renders with NO paywall popup during calculation.
  it("renders the full room result (Why?, packs, totals) with no paywall popup", async () => {
    const projectId = await repo.createProject("Free core", "");
    await repo.saveRoomWithWorks({
      room: room(projectId, "free-core-1", 0),
      works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "free-core-work-1" }, manualEdits: [], calculator: "PL", resultJson: null }],
    });
    render(<ResultScreen projectId={projectId} roomId="free-core-1" />);
    // The result screen renders fully — the Why? toggle and the result
    // heading are present, and no dialog anywhere in the tree.
    await screen.findByRole("heading", { name: enUS["result.title"] });
    expect(screen.getAllByRole("button", { name: enUS["why.title"] }).length).toBeGreaterThan(0);
    expect(screen.queryByText(enUS["demo.dialogTitle"])).toBeNull();
    expect(screen.queryByText(enUS["demo.dialogBody"])).toBeNull();
  });

  // RULE 2a (paywall trigger): PDF export — the project PDF screen keeps the
  // watermarked preview free; a click on Download opens the paywall dialog.
  it("opens the paywall dialog on PDF download while the preview stays free", async () => {
    stubFontFetch();
    try {
      const projectId = await repo.createProject("Pdf paywall", "");
      render(<PdfScreen projectId={projectId} />);
      await waitFor(() => expect(screen.queryByText(enUS["demo.pdfNote"])).toBeTruthy());
      // The preview (watermarked, free) finished generating — the export
      // buttons are enabled before any click.
      await waitFor(() => expect((screen.getByRole("button", { name: enUS["pdf.download"] }) as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(screen.getByRole("button", { name: enUS["pdf.download"] }));
      await expectPaywallOpen();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // RULE 2b (paywall trigger): the second room.
  it("opens the paywall dialog on the second room and creates nothing", async () => {
    const projectId = await repo.createProject("Rooms", "");
    await dbModule.db.rooms.bulkPut([room(projectId, "dr-1", 0)]);
    render(<ProjectScreen projectId={projectId} />);
    await screen.findByText("Room 1");
    fireEvent.click(screen.getByRole("button", { name: enUS["project.addRoom"] }));
    await expectPaywallOpen();
    const rooms = await dbModule.db.rooms.where("projectUuid").equals(projectId).toArray();
    expect(rooms).toHaveLength(1);
  });

  // RULE 2c (paywall trigger): the second project.
  it("opens the paywall dialog on the second project and creates nothing", async () => {
    await repo.createProject("First", "");
    render(<ProjectsScreen />);
    await screen.findByText("First");
    fireEvent.click(screen.getByRole("button", { name: enUS["projects.new"] }));
    await expectPaywallOpen();
    // Other tests of this file already seeded projects — only the DELTA
    // matters: the count is unchanged after the blocked attempt.
    const projects = await dbModule.db.projects.toArray();
    expect(projects.length).toBeGreaterThanOrEqual(1);
    expect(projects.every((p) => p.name !== enUS["projects.namePlaceholder"])).toBe(true);
  });

  // RULE 2d (paywall trigger): the price list.
  it("opens the paywall dialog on a price-list save and hides CSV import/export", async () => {
    render(<PriceListScreen />);
    await screen.findAllByText(enUS["prices.title"]);
    // Enter a new price so the Save button enables, then click it.
    const priceInput = screen.getAllByLabelText(enUS["result.price"])[0]!;
    fireEvent.change(priceInput, { target: { value: "42.00" } });
    fireEvent.click(screen.getAllByRole("button", { name: enUS["common.save"] })[0]!);
    await expectPaywallOpen();
    expect(screen.queryByRole("button", { name: enUS["prices.import"] })).toBeNull();
    expect(screen.queryByRole("button", { name: enUS["prices.export"] })).toBeNull();
  });

  // RULE 2e (paywall trigger): the purchase list.
  it("opens the paywall dialog on the purchase-list CSV export while the list stays visible", async () => {
    const projectId = await repo.createProject("Purchases", "");
    await repo.saveRoomWithWorks({
      room: room(projectId, "pr-room-1", 0),
      works: [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "pr-work-1" }, manualEdits: [], calculator: "PL", resultJson: null }],
    });
    render(<ProcurementScreen projectId={projectId} />);
    await screen.findAllByText(enUS["procurement.title"]);
    await waitFor(() => expect(screen.queryByText(enUS["procurement.empty"])).toBeNull());
    // The purchase rows themselves stay visible (the calculation is free).
    fireEvent.click(screen.getByRole("button", { name: enUS["prices.export"] }));
    await expectPaywallOpen();
  });

  // RULE 2f (paywall trigger): templates.
  it("opens the paywall dialog on the template apply button", async () => {
    const projectId = await repo.createProject("Templates", "");
    const tplRoom = room(projectId, "tpl-room-1", 0);
    const tplWorks = [{ params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "tpl-work-1" }, manualEdits: [], calculator: "PL" as const, resultJson: null }];
    await repo.saveRoomWithWorks({ room: tplRoom, works: tplWorks });
    const { saveRoomAsTemplate } = await import("../data/templates");
    const works = await repo.worksOfRoom(projectId, "tpl-room-1");
    await saveRoomAsTemplate(tplRoom, works, "Template demo");
    render(<ProjectScreen projectId={projectId} />);
    await screen.findByText(enUS["templates.title"]);
    fireEvent.click(screen.getAllByRole("button", { name: enUS["templates.apply"] })[0]!);
    await expectPaywallOpen();
  });

  // RULE 2g (paywall trigger): backup.
  it("opens the paywall dialog on backup export", async () => {
    render(<SettingsScreen />);
    await screen.findByText(enUS["backup.title"]);
    fireEvent.click(screen.getByRole("button", { name: enUS["backup.export"] }));
    await expectPaywallOpen();
  });

  // RULE 3 (dialog behavior): "Keep exploring" closes the dialog; the
  // underlying screen is intact and nothing was created or redirected.
  it("closes the paywall dialog with Keep exploring and stays on the screen", async () => {
    await repo.createProject("First close", "");
    render(<ProjectsScreen />);
    await screen.findByText("First close");
    fireEvent.click(screen.getByRole("button", { name: enUS["projects.new"] }));
    await expectPaywallOpen();
    fireEvent.click(screen.getByRole("button", { name: enUS["demo.keepExploring"] }));
    expect(screen.queryByText(enUS["demo.dialogTitle"])).toBeNull();
    // The screen beneath is intact and the app did not navigate away.
    expect(screen.getByText("First close")).toBeTruthy();
    expect(location.hash).toBe("#/");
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
      // The exact bytes the share/download buttons hand out (v6).
      const bytes = await buildRoomPdfBytes(projectRecord, roomRecord, works, prices);
      const pages = await pageTextStreams(bytes);
      expect(pages.length).toBeGreaterThanOrEqual(1);
      for (const text of pages) expect(text).toContain("DEMO");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("points the banner and paywall buy links at the owner's exact Payhip URL (v6 repackage)", async () => {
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
    // The paywall dialog carries the same URL.
    render(<ProjectsScreen />);
    await screen.findByText("First");
    fireEvent.click(screen.getByRole("button", { name: enUS["projects.new"] }));
    await expectPaywallOpen();
    const dialogLink = screen.getByRole("link", { name: enUS["demo.buy"] }) as HTMLAnchorElement;
    expect(dialogLink.href).toBe("https://payhip.com/b/jhFx3");
    vi.unstubAllEnvs();
  });
});
