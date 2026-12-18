/**
 * Accessibility audit (v3 stage 4): axe-core over the main screens in jsdom,
 * with a seeded fake-indexeddb so the async data paths resolve. The gate is
 * "no critical or serious violations"; minor findings are logged for conscious
 * triage but allowed.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ProjectScreen } from "./screens/ProjectScreen";
import { RoomScreen } from "./screens/RoomScreen";
import { ResultScreen } from "./screens/ResultScreen";
import { PriceListScreen } from "./screens/PriceListScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { TrashScreen } from "./screens/TrashScreen";
import { createProject, saveRoomWithWorks, worksOfRoom } from "../data/repo";
import { DEFAULT_PLASTER_PARAMS } from "./model/workflow";
import type { RoomRecord } from "../data/db";

// createProject mints its own uuid — captured in beforeAll.
let PROJECT_ID = "";
const ROOM_ID = "audit-room-1";

beforeAll(async () => {
  PROJECT_ID = await createProject("Audit House", "1 Main St");
  const room: RoomRecord = {
    uuid: ROOM_ID,
    projectUuid: PROJECT_ID,
    rev: 0,
    name: "Audit Room",
    order: 0,
    lengthFt: "12",
    widthFt: "10",
    heightFt: "8",
    panoramicWalls: [],
    openingGroups: [
      { id: "audit-door-1", kind: "door", count: 1, widthIn: "36", heightIn: "80", wallId: "L1" },
    ],
    comment: null,
  };
  await saveRoomWithWorks({
    room,
    works: [
      {
        params: { ...DEFAULT_PLASTER_PARAMS, workUuid: "audit-work-1" },
        manualEdits: [],
        calculator: "PL",
        resultJson: null,
      },
    ],
  });
});

/** Runs axe on the mounted screen and asserts no critical/serious violations. */
async function expectNoCriticalViolations(label: string): Promise<void> {
  const container = document.querySelector("main") ?? document.body;
  const results = await axe.run(container);
  const blocking = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  const summary = blocking.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} nodes — ${v.help}`);
  expect(summary, `${label}: critical/serious axe violations`).toEqual([]);
  const minor = results.violations.filter((v) => v.impact !== "critical" && v.impact !== "serious");
  if (minor.length > 0) {
    console.warn(`${label}: minor axe findings`, minor.map((v) => `${v.id} (${v.impact})`));
  }
}

describe("accessibility audit (axe-core)", () => {
  afterEach(() => {
    cleanup();
  });

  it("projects list screen", async () => {
    render(<ProjectsScreen />);
    await screen.findAllByText("Audit House");
    await expectNoCriticalViolations("ProjectsScreen");
    cleanup();
  });

  it("project screen", async () => {
    render(<ProjectScreen projectId={PROJECT_ID} />);
    await screen.findAllByText("Audit Room");
    await expectNoCriticalViolations("ProjectScreen");
    cleanup();
  });

  it("room screen", async () => {
    render(<RoomScreen projectId={PROJECT_ID} roomId={ROOM_ID} />);
    await screen.findAllByText("Audit Room");
    await expectNoCriticalViolations("RoomScreen");
    cleanup();
  });

  it("room result screen", async () => {
    const works = await worksOfRoom(PROJECT_ID, ROOM_ID);
    expect(works.length).toBeGreaterThan(0);
    render(<ResultScreen projectId={PROJECT_ID} roomId={ROOM_ID} />);
    await screen.findAllByText("Audit Room");
    await expectNoCriticalViolations("ResultScreen");
    cleanup();
  });

  it("price list screen", async () => {
    render(<PriceListScreen />);
    await screen.findByRole("heading", { level: 1 });
    await expectNoCriticalViolations("PriceListScreen");
    cleanup();
  });

  it("settings screen", async () => {
    render(<SettingsScreen />);
    await screen.findByRole("heading", { level: 1 });
    await expectNoCriticalViolations("SettingsScreen");
    cleanup();
  });

  it("trash screen", async () => {
    render(<TrashScreen />);
    await screen.findByRole("heading", { level: 1 });
    await expectNoCriticalViolations("TrashScreen");
    cleanup();
  });
});
