/**
 * Quick estimate + first-run welcome (v7 stage A): the tap-to-estimate path
 * creates the localized "Estimate <date>" project with its first room and
 * lands in the room input; the welcome shows only on the first run (the
 * flag lives in localStorage — the Dexie schema is untouched); in the demo
 * past the project cap the existing upsell dialog opens instead — the limit
 * behavior is unchanged.
 */

// @vitest-environment jsdom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { enUS, setUiLocale } from "../i18n";
import { db } from "../data/db";
import { markWelcomeSeen, quickEstimateName, welcomePending } from "./quick-estimate";

const WELCOME_TITLE = enUS["welcome.title"];

/** Renders the app, past the welcome (Start) when it is showing. */
async function renderAppPastWelcome(): Promise<void> {
  const { App } = await import("./App");
  location.hash = "#/";
  await act(async () => {
    render(<App />);
  });
  const start = screen.queryByRole("button", { name: enUS["welcome.start"] });
  if (start !== null) {
    fireEvent.click(start);
  }
}

beforeEach(() => {
  localStorage.clear();
  setUiLocale("en-US");
});

afterEach(async () => {
  cleanup();
  vi.unstubAllEnvs();
  await Promise.all([db.projects.clear(), db.rooms.clear(), db.works.clear(), db.settings.clear()]);
});

describe("first-run welcome", () => {
  it("welcomePending is true before Start and false after markWelcomeSeen", () => {
    expect(welcomePending()).toBe(true);
    markWelcomeSeen();
    expect(welcomePending()).toBe(false);
  });

  it("shows the welcome overlay on the first run; Start dismisses it", async () => {
    const { App } = await import("./App");
    location.hash = "#/";
    await act(async () => {
      render(<App />);
    });
    expect(screen.getByRole("dialog", { name: WELCOME_TITLE })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: enUS["welcome.start"] }));
    expect(screen.queryByRole("dialog", { name: WELCOME_TITLE })).toBeNull();
  });

  it("does not show the welcome when the flag is already set", async () => {
    markWelcomeSeen();
    const { App } = await import("./App");
    location.hash = "#/";
    await act(async () => {
      render(<App />);
    });
    expect(screen.queryByRole("dialog", { name: WELCOME_TITLE })).toBeNull();
  });

  it("the welcome overlay passes the axe audit (no critical/serious)", async () => {
    const { App } = await import("./App");
    location.hash = "#/";
    await act(async () => {
      render(<App />);
    });
    const results = await axe.run(document.body);
    const blocking = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
    const summary = blocking.map((v) => `${v.id} (${v.impact}): ${v.nodes.length} nodes — ${v.help}`);
    expect(summary).toEqual([]);
  });
});

describe("quick estimate", () => {
  it("names the project in the active UI language", () => {
    setUiLocale("ru-RU");
    expect(quickEstimateName(new Date("2026-12-19T12:00:00Z")).startsWith("Смета")).toBe(true);
    setUiLocale("en-US");
    expect(quickEstimateName(new Date("2026-12-19T12:00:00Z")).startsWith("Estimate")).toBe(true);
  });

  it("one tap creates the project with a first room and opens the room input", async () => {
    await renderAppPastWelcome();
    fireEvent.click(screen.getByRole("button", { name: enUS["home.quickEstimate"] }));
    // The room input screen renders (the dimensions heading is room-screen-only).
    await screen.findByRole("heading", { level: 3, name: enUS["room.dimensions"] });
    // One project named "Estimate <date>", one room with the 12×10×8 quick entry.
    const projects = await db.projects.toArray();
    expect(projects).toHaveLength(1);
    expect(projects[0]!.name.startsWith("Estimate")).toBe(true);
    expect(projects[0]!.address).toBeNull();
    const rooms = await db.rooms.where("projectUuid").equals(projects[0]!.uuid).toArray();
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.lengthFt).toBe("12");
    expect(rooms[0]!.widthFt).toBe("10");
    expect(rooms[0]!.heightFt).toBe("8");
    expect(location.hash).toBe(`#/project/${projects[0]!.uuid}/room/${rooms[0]!.uuid}`);
  });

  it("demo past the cap: the upsell dialog opens and no second project is created", async () => {
    vi.stubEnv("VITE_DEMO", "1");
    const { createProject } = await import("../data/repo");
    await createProject("First", "");
    await renderAppPastWelcome();
    fireEvent.click(screen.getByRole("button", { name: enUS["home.quickEstimate"] }));
    await screen.findByText(enUS["demo.dialogTitle"]);
    expect(await db.projects.count()).toBe(1);
  });
});
