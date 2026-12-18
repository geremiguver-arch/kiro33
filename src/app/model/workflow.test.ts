/**
 * Workflow tests: the US-01 scenario (12×10×8 ft, 2 doors + 1 window →
 * wallNet 300 sq ft, floor 120 sq ft) through the UI bridge, and the F-11
 * manual-edit semantics — fix, suppress, manual add, return to calculation —
 * with totals recomputed through the core summarizer only.
 */

import { describe, expect, it } from "vitest";
import type { ManualEditData, OpeningGroupData, RoomRecord } from "../../data/db";
import {
  applyManualEdits,
  areaFt2Display,
  computeRoomSummary,
  computeWorkEstimate,
  DEFAULT_PLASTER_PARAMS,
  formatMinor,
  parseMoneyMinor,
  readAdjustments,
  readPlasterParams,
  readWorkParams,
  type PriceMap,
} from "./workflow";
import { parseSnapshot, serializeSnapshot } from "./snapshot";
import { summarizeEstimate } from "../../core/calc";

function usRoom(): RoomRecord {
  return {
    uuid: "room-1",
    projectUuid: "project-1",
    rev: 0,
    name: "Test room",
    order: 0,
    lengthFt: "12",
    widthFt: "10",
    heightFt: "8",
    panoramicWalls: [],
    openingGroups: [
      { id: "g1", kind: "door", count: 2, widthIn: "36", heightIn: "80", wallId: "L2" },
      { id: "g2", kind: "window", count: 1, widthIn: "48", heightIn: "36", wallId: "W1" },
    ],
    comment: null,
  };
}

const PRICES: PriceMap = new Map([
  ["plaster-mix-bag", 2550],
  ["primer-pack", 1800],
  ["beacons", 120],
  ["mesh-roll", 3200],
  ["tile-floor-box", 2800],
  ["tile-wall-box", 2400],
  ["glue-bag", 1650],
  ["grout-pack", 1200],
]);

/** US-01 reference: mixTarget = 1320 lb → 27 × 50 lb bags; 27 × $25.50 = $688.50. */
function plasterEstimate(edits: readonly ManualEditData[] = []) {
  return computeWorkEstimate(usRoom(), DEFAULT_PLASTER_PARAMS, edits, PRICES, readAdjustments({}));
}

describe("workflow: US-01 plaster through the UI bridge", () => {
  it("matches the core reference quantities and money", () => {
    const est = plasterEstimate();
    const mix = est.effective.find((l) => l.slotKey === "pl.mix.bags");
    expect(mix).toBeDefined();
    expect(mix?.packs).toBe(27n);
    expect(mix?.amountMinor).toBe(68850n);
    // wallNet 300 sq ft exact → summary materials = bags, labor = 300 × $3.25 = $975
    const labor = est.effective.find((l) => l.slotKey === "pl.labor");
    expect(labor?.amountMinor).toBe(97500n);
    expect(est.summary.docNetMinor).toBe(68850n + 97500n);
    // geometry: wallNet 300 sq ft, floor 120 sq ft exact
    expect(est.geometry.warnings.length).toBe(0);
  });

  it("renders live summary numbers from core geometry only", () => {
    const est = plasterEstimate();
    // 300 sq ft exact → displayed as "300.00 sq ft" via the exact factor table
    expect(areaFt2Display(est.geometry.wallNetM2)).toBe("300.00");
    expect(areaFt2Display(est.geometry.floorM2)).toBe("120.00");
  });

  it("formats money and parses user dollar input", () => {
    expect(formatMinor(1234567n)).toBe("$12,345.67");
    expect(formatMinor(null)).toBe("—");
    expect(parseMoneyMinor("$25.50")).toBe(2550);
    // N-01 precision: money input accepts at most 2 decimals — anything
    // finer is invalid, never silently rounded
    expect(parseMoneyMinor("0.005")).toBeNull();
  });

  it("round-trips the result snapshot without losing bigint", () => {
    const est = plasterEstimate();
    const json = serializeSnapshot(est.base, est.effective, est.summary);
    const parsed = parseSnapshot(json);
    expect(parsed).not.toBeNull();
    const mix = parsed?.base.lines.find((l) => l.slotKey === "pl.mix.bags");
    expect(mix?.packs).toBe(27n);
    expect(mix?.amountMinor).toBe(68850n);
    expect(parsed?.summary.docNetMinor).toBe(166350n);
  });

  it("readWorkParams falls back to defaults on corrupt payloads", () => {
    const params = readWorkParams({ kind: "PL", thicknessIn: "garbage" as unknown as never, layers: 99 });
    expect(params.kind).toBe("PL");
    expect(params.kind === "PL" && params.layers).toBe(30); // clamped to the N-03 range
    expect(readPlasterParams({}).layers).toBe(1);
  });
});

describe("workflow: F-11 manual edits", () => {
  it("a price fix marks the line 'edited' and recomputes the total", () => {
    const est = plasterEstimate([{ kind: "fix", slotKey: "pl.mix.bags", qty: null, unit: null, unitPriceMinor: 2000 }]);
    const mix = est.effective.find((l) => l.slotKey === "pl.mix.bags");
    expect(mix?.source).toBe("edited");
    expect(mix?.amountMinor).toBe(27n * 2000n); // packs × new price
    expect(est.summary.subtotalMinor).toBe(27n * 2000n + 97500n);
  });

  it("a quantity fix bills the edited quantity at the price", () => {
    const est = plasterEstimate([{ kind: "fix", slotKey: "pl.mix.bags", qty: "30", unit: null, unitPriceMinor: null }]);
    const mix = est.effective.find((l) => l.slotKey === "pl.mix.bags");
    expect(mix?.source).toBe("edited");
    expect(mix?.amountMinor).toBe(30n * 2550n);
  });

  it("suppress hides the line and excludes it from totals", () => {
    const est = plasterEstimate([{ kind: "suppress", slotKey: "pl.labor" }]);
    expect(est.effective.find((l) => l.slotKey === "pl.labor")).toBeUndefined();
    expect(est.summary.subtotalMinor).toBe(68850n);
  });

  it("removing edits returns the line to the calculated values", () => {
    const edits: ManualEditData[] = [{ kind: "fix", slotKey: "pl.mix.bags", qty: "99", unit: "box", unitPriceMinor: 1 }];
    const fixed = plasterEstimate(edits);
    expect(fixed.effective.find((l) => l.slotKey === "pl.mix.bags")?.amountMinor).toBe(99n);
    const restored = plasterEstimate([]);
    expect(restored.effective.find((l) => l.slotKey === "pl.mix.bags")?.amountMinor).toBe(68850n);
    expect(restored.effective.find((l) => l.slotKey === "pl.mix.bags")?.source).toBe("auto");
  });

  it("a manual line is appended, marked and included in the total", () => {
    const est = plasterEstimate([
      { kind: "manual", slotKey: "manual-1", label: "Demo line", groupId: "OTHER", qty: "2", unit: "pcs", unitPriceMinor: 1500 },
    ]);
    const manual = est.effective.find((l) => l.slotKey === "manual-1");
    expect(manual?.source).toBe("manual");
    expect(manual?.amountMinor).toBe(3000n);
    expect(est.summary.docNetMinor).toBe(68850n + 97500n + 3000n);
  });

  it("applyManualEdits keeps auto lines untouched without edits", () => {
    const est = plasterEstimate();
    const direct = summarizeEstimate(applyManualEdits(est.base.lines, []), {
      uplift: { mode: "NONE", percent: { n: 0n, d: 1n } },
      discount: { mode: "NONE", value: { n: 0n, d: 1n } },
    });
    expect(direct.subtotalMinor).toBe(est.summary.subtotalMinor);
  });

  it("markup flows through the core summarizer", () => {
    const est = computeWorkEstimate(usRoom(), DEFAULT_PLASTER_PARAMS, [], PRICES, {
      upliftMode: "MARKUP",
      upliftPct: "10",
      discountMode: "NONE",
      discountValue: "0",
    });
    // markup base = materials + labor = 166350 → M(166350 × 1.1) = 182985
    expect(est.summary.upliftTotalMinor).toBe(182985n - 166350n);
    expect(est.summary.docNetMinor).toBe(182985n);
  });
});

// ---------------------------------------------------------------------------
// GEO-02 (v2.3.4): the persisted confirmation of unassigned openings outside
// the panorama reaches the core and clears the preliminary flag.
// ---------------------------------------------------------------------------

describe("GEO-02: unassigned openings outside the panorama", () => {
  function panoRoom(group: OpeningGroupData): RoomRecord {
    return {
      uuid: "room-pano",
      projectUuid: "project-1",
      rev: 0,
      name: "Pano room",
      order: 0,
      lengthFt: "12",
      widthFt: "10",
      heightFt: "8",
      panoramicWalls: ["L1"],
      openingGroups: [group],
      comment: null,
    };
  }

  const door: OpeningGroupData = { id: "g1", kind: "door", count: 1, widthIn: "36", heightIn: "80", wallId: null };

  it("an unassigned opening with a panorama present stays preliminary", () => {
    const geometry = computeRoomSummary(panoRoom(door), "imperial");
    expect(geometry.preliminary).toBe(true);
    expect(geometry.warnings.some((w) => w.code === "UNASSIGNED_OPENINGS_WITH_PANORAMA")).toBe(true);
  });

  it("the persisted confirmation clears the preliminary flag", () => {
    const geometry = computeRoomSummary(panoRoom({ ...door, confirmedOutsidePanorama: true }), "imperial");
    expect(geometry.preliminary).toBe(false);
    expect(geometry.warnings.some((w) => w.code === "UNASSIGNED_OPENINGS_WITH_PANORAMA")).toBe(false);
  });

  it("an absent flag behaves as unconfirmed (pre-v2.3.4 records)", () => {
    const group = { ...door } as OpeningGroupData;
    delete group.confirmedOutsidePanorama;
    const geometry = computeRoomSummary(panoRoom(group), "imperial");
    expect(geometry.preliminary).toBe(true);
  });
});
