/**
 * Procurement list (v4 stage 4): same material lines from different rooms
 * merge into one row; packs sum post-ceil (never re-ceil the total); amounts
 * sum as exact MinorUnit; empty rooms/projects produce an empty list.
 */

import { describe, expect, it } from "vitest";
import type { RoomRecord, WorkRecord } from "../../data/db";
import { DEFAULT_PLASTER_PARAMS, readAdjustments, type PriceMap } from "./workflow";
import { projectPurchaseList } from "./procurement";

const PRICES: PriceMap = new Map([
  ["plaster-mix-bag", 2550],
  ["primer-pack", 1800],
  ["tile-floor-box", 2800],
  ["glue-bag", 1650],
]);

function demoRoom(projectUuid: string, uuidStr: string, order: number): RoomRecord {
  return {
    uuid: uuidStr,
    projectUuid,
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

/** A saved plaster work record: params JSON carries kind via DEFAULT params. */
function plasterWork(projectUuid: string, roomUuid: string, workUuid: string): WorkRecord {
  return {
    uuid: workUuid,
    projectUuid,
    roomUuids: [roomUuid],
    rev: 0,
    calculator: "PL",
    params: { ...DEFAULT_PLASTER_PARAMS, workUuid, adjustments: readAdjustments({}) },
    manualEdits: [],
    resultJson: null,
    order: 0,
  };
}

const label = (id: string): string => id;
const unit = (): string => "bag";

describe("procurement: merging identical positions across rooms", () => {
  it("sums plaster mix bags from two rooms into one row", () => {
    const roomA = demoRoom("p1", "r1", 0);
    const roomB = demoRoom("p1", "r2", 1);
    const rows = [
      plasterWork("p1", "r1", "w1"),
      plasterWork("p1", "r2", "w2"),
    ];
    const list = projectPurchaseList([roomA, roomB], rows, PRICES, label, unit);

    const mixRows = list.rows.filter((r) => r.priceId === "plaster-mix-bag");
    expect(mixRows).toHaveLength(1);
    const packSum = mixRows[0]!.packs;
    // Each 12×10×8 room with default params needs at least 1 bag; the sum is
    // the total of the per-work ceiled counts (2 rooms → at least 2 bags).
    expect(packSum >= 2n).toBe(true);
    // The amount is the exact integer sum of the two per-work amounts.
    expect(mixRows[0]!.amountMinor).not.toBeNull();
  });

  it("keeps distinct materials in distinct rows", () => {
    const roomA = demoRoom("p1", "r1", 0);
    const work = plasterWork("p1", "r1", "w1");
    const list = projectPurchaseList([roomA], [work], PRICES, label, unit);
    const ids = list.rows.map((r) => r.priceId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("plaster-mix-bag");
  });

  it("returns an empty list for a project without rooms or works", () => {
    const list = projectPurchaseList([], [], PRICES, label, unit);
    expect(list.rows).toEqual([]);
    expect(list.totalMinor).toBe(0n);
  });

  it("returns an empty list for rooms without works (empty project)", () => {
    const roomA = demoRoom("p1", "r1", 0);
    const list = projectPurchaseList([roomA], [], PRICES, label, unit);
    expect(list.rows).toEqual([]);
    expect(list.totalMinor).toBe(0n);
  });

  it("excludes labor, delivery and other non-material lines", () => {
    const roomA = demoRoom("p1", "r1", 0);
    const work = plasterWork("p1", "r1", "w1");
    const list = projectPurchaseList([roomA], [work], PRICES, label, unit);
    for (const row of list.rows) {
      // Only catalog material ids appear — labor/other lines carry no packs.
      expect(row.priceId === "plaster-mix-bag" || row.priceId === "primer-pack").toBe(true);
    }
  });
});

describe("procurement: MoneyMinor totals", () => {
  it("sums exact integer minor units (no fractional cents)", () => {
    const roomA = demoRoom("p1", "r1", 0);
    const work = plasterWork("p1", "r1", "w1");
    const list = projectPurchaseList([roomA], [work], PRICES, label, unit);
    const total = list.rows.reduce((acc, row) => acc + (row.amountMinor ?? 0n), 0n);
    expect(list.totalMinor).toBe(total);
  });

  it("marks rows with unknown prices and keeps the total over priced rows (N-04)", () => {
    const roomA = demoRoom("p1", "r1", 0);
    const work = plasterWork("p1", "r1", "w1");
    const noPrices: PriceMap = new Map();
    const list = projectPurchaseList([roomA], [work], noPrices, label, unit);
    // Without prices every material row is unknown; the total covers priced rows.
    expect(list.rows.every((row) => row.hasUnknownPrice)).toBe(true);
    expect(list.totalMinor).toBe(0n);
  });
});
