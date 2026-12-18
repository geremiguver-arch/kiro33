/**
 * Stage-1 regional scenario tests over the UI bridge (TZ §12):
 * PL-T05-UA and TI-T06-PL through estimateFromRecords with metric rooms,
 * the FIN-T05 project summary in RUB, FIN-T01..T03 as UI-level scenarios
 * in RUB, and the project regional snapshot (REG-DATA, F-14).
 */

import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  estimateFromRecords,
  readWorkParams,
  type PriceMap,
} from "./workflow";
import { summarizeEstimate, type DocumentAdjustments } from "../../core/calc";
import { applyDocumentDiscount, lineGrossMinor } from "../../core/money";
import { fromDecimalString, fromInt } from "../../core/rational";
import { db } from "../../data/db";
import { createProject, loadAppSettings, newProject, saveAppSettings } from "../../data/repo";
import type { EstimateLine } from "../../core/calc";
import type { ManualEditData, RoomRecord } from "../../data/db";
import { regionProfile } from "../../data/regions";

/** Metric room: dimensions in metres (unit system metric). */
function metricRoom(projectUuid: string, name: string, l: string, w: string, h: string, order = 0): RoomRecord {
  return {
    uuid: `room-${name}`,
    projectUuid,
    rev: 0,
    name,
    order,
    lengthFt: "",
    widthFt: "",
    heightFt: "",
    lengthM: l,
    widthM: w,
    heightM: h,
    panoramicWalls: [],
    openingGroups: [],
    comment: null,
  };
}

function emptyPrices(...ids: [string, number][]): PriceMap {
  return new Map(ids);
}

// ---------------------------------------------------------------------------
// PL-T05-UA: 12 m², 10 mm, 1.2 kg/(m²·mm), 7×25 kg @190 UAH, labor 210 UAH/m²
// ---------------------------------------------------------------------------

const PL_T05_UA_PARAMS = {
  kind: "PL",
  unitSystem: "metric",
  thicknessMm: "10",
  layers: 1,
  rateKgPerM2PerMm: "1.2",
  bagKg: "25",
  reservePct: "10",
  laborRatePerM2Minor: 21000, // 210 UAH/m²
  laborCoef: "1",
};

describe("PL-T05-UA through estimateFromRecords (metric)", () => {
  const room = metricRoom("p-ua", "UA room", "2", "1", "2"); // P×H = 12 m² net
  const prices = emptyPrices(["plaster-mix-bag", 19000]); // 190 UAH per 25 kg bag

  it("buys 7 bags, material 1 330 UAH, labor 2 520 UAH, pre-tax 3 850 UAH", () => {
    const est = estimateFromRecords(room, PL_T05_UA_PARAMS, [], prices);
    const mix = est.effective.find((l) => l.slotKey === "pl.mix.bags");
    expect(mix?.packs).toBe(7n);
    expect(mix?.amountMinor).toBe(133000n); // 1 330.00 UAH
    const labor = est.effective.find((l) => l.slotKey === "pl.labor");
    expect(labor?.amountMinor).toBe(252000n); // 2 520.00 UAH
    expect(est.summary.docNetMinor).toBe(385000n); // 3 850.00 UAH pre-tax
  });

  it("confirmed VAT 20% EXCLUSIVE: tax 770 UAH, total 4 620 UAH (REG-T-UA)", () => {
    const est = estimateFromRecords(room, PL_T05_UA_PARAMS, [], prices, {
      type: "VAT",
      mode: "EXCLUSIVE",
      ratePct: fromInt(20n),
    });
    expect(est.summary.taxTotalMinor).toBe(77000n); // 770.00 UAH
    expect(est.summary.totalMinor).toBe(462000n); // 4 620.00 UAH
  });

  it("the metric params round-trip through readWorkParams", () => {
    const params = readWorkParams(PL_T05_UA_PARAMS, "metric");
    expect(params.unitSystem).toBe("metric");
    if (params.unitSystem === "metric" && params.kind === "PL") expect(params.thicknessMm).toBe("10");
  });
});

// ---------------------------------------------------------------------------
// TI-T06-PL: 12 m² floor, 600×600 tile, 1.44 m² box @80 PLN, glue customer-paid
// ---------------------------------------------------------------------------

const TI_T06_PL_PARAMS = {
  kind: "TI",
  unitSystem: "metric",
  floor: {
    enabled: true,
    boxAreaM2: "1.44",
    sideMm: "600",
    wastePct: "15",
    glueEnabled: true,
    glueRateKgPerM2: "4",
    glueLayers: 1,
    glueBagKg: "25",
    laborRatePerM2Minor: 7000, // 70 PLN/m²
  },
  walls: {
    enabled: false,
    boxAreaM2: "1.44",
    sideMm: "200",
    wastePct: "15",
    glueEnabled: false,
    glueRateKgPerM2: "4",
    glueLayers: 1,
    glueBagKg: "25",
    laborRatePerM2Minor: null,
  },
  grout: {
    enabled: false,
    mode: "GEO",
    jointWidthMm: "3",
    jointDepthMm: "8",
    yieldKgPerL: "1.6",
    rateKgPerM2: "0.5",
    packKg: "2",
    reservePct: "0",
  },
  extras: { holesCount: 0, holesPriceMinor: null, cornersCount: 0, cornersPriceMinor: null, cutsCount: 0, cutsPriceMinor: null },
};

describe("TI-T06-PL through estimateFromRecords (metric)", () => {
  const room = metricRoom("p-pl", "PL room", "4", "3", "2.5"); // floor 12 m²
  // Glue is customer-provided: an explicit 0 price is "no charge" (N-04).
  const prices = emptyPrices(
    ["tile-floor-box", 8000], // 80 PLN per 1.44 m² box
    ["glue-bag", 0],
  );

  it("10 boxes 800 PLN, zero-priced glue, labor 840 PLN, pre-tax 1 640 PLN", () => {
    const est = estimateFromRecords(room, TI_T06_PL_PARAMS, [], prices);
    const boxes = est.effective.find((l) => l.slotKey === "ti.floor.boxes");
    expect(boxes?.packs).toBe(10n); // 13.8 m² / 1.44 → 10
    expect(boxes?.amountMinor).toBe(80000n); // 800.00 PLN
    const glue = est.effective.find((l) => l.slotKey === "ti.floor.glue");
    expect(glue?.amountMinor).toBe(0n); // explicit zero: no charge (N-04)
    expect(glue?.status).toBe("complete");
    const labor = est.effective.find((l) => l.slotKey === "ti.floor.labor");
    expect(labor?.amountMinor).toBe(84000n); // 840.00 PLN
    expect(est.summary.docNetMinor).toBe(164000n); // 1 640.00 PLN pre-tax
  });

  it("confirmed VAT 23% EXCLUSIVE: tax 377.20, total 2 017.20 PLN (REG-T-PL)", () => {
    const est = estimateFromRecords(room, TI_T06_PL_PARAMS, [], prices, {
      type: "VAT",
      mode: "EXCLUSIVE",
      ratePct: fromInt(23n),
    });
    expect(est.summary.taxTotalMinor).toBe(37720n); // 377.20 PLN
    expect(est.summary.totalMinor).toBe(201720n); // 2 017.20 PLN
  });

  it("user rate 8% EXCLUSIVE: tax 131.20, total 1 771.20 PLN", () => {
    const est = estimateFromRecords(room, TI_T06_PL_PARAMS, [], prices, {
      type: "VAT",
      mode: "EXCLUSIVE",
      ratePct: fromInt(8n),
    });
    expect(est.summary.taxTotalMinor).toBe(13120n);
    expect(est.summary.totalMinor).toBe(177120n);
  });

  it("INCLUSIVE 123.00 PLN at 23% contains 23.00 PLN of tax (REG-T-PL)", () => {
    const est = estimateFromRecords(room, TI_T06_PL_PARAMS, [], prices, {
      type: "VAT",
      mode: "INCLUSIVE",
      ratePct: fromInt(23n),
    });
    // The whole estimate is not 123 PLN; the INCLUSIVE invariant itself is
    // asserted in tax.test.ts. Here: docNet is unchanged and tax is inside.
    expect(est.summary.taxIncluded).toBe(true);
    expect(est.summary.totalMinor).toBe(164000n);
    // 164000 × 23/123 = 30 666.67 → half-up 30 667 minor.
    expect(est.summary.taxTotalMinor).toBe(30667n);
  });
});

// ---------------------------------------------------------------------------
// FIN-T05: project summary through estimateFromRecords — PL-T01 (37 950) +
// TI-T01 (61 000) + manual work 2 050 + delivery 1 500, discount 5% → 97 375 RUB
// ---------------------------------------------------------------------------

const PL_T01_PARAMS = {
  kind: "PL",
  unitSystem: "metric",
  thicknessMm: "20",
  layers: 1,
  rateKgPerM2PerMm: "1.5",
  bagKg: "30",
  reservePct: "10",
  laborRatePerM2Minor: 85000, // 850 RUB/m²
  laborCoef: "1",
};

const TI_T01_PARAMS = {
  kind: "TI",
  unitSystem: "metric",
  floor: {
    enabled: true,
    boxAreaM2: "1.44",
    sideMm: "600",
    wastePct: "15",
    glueEnabled: true,
    glueRateKgPerM2: "4",
    glueLayers: 1,
    glueBagKg: "25",
    laborRatePerM2Minor: 90000, // 900 RUB/m²
  },
  walls: {
    enabled: false,
    boxAreaM2: "1.44",
    sideMm: "200",
    wastePct: "15",
    glueEnabled: false,
    glueRateKgPerM2: "4",
    glueLayers: 1,
    glueBagKg: "25",
    laborRatePerM2Minor: null,
  },
  grout: {
    enabled: true,
    mode: "GEO",
    jointWidthMm: "3",
    jointDepthMm: "8",
    yieldKgPerL: "1.6",
    rateKgPerM2: "0.5",
    packKg: "2",
    reservePct: "0",
  },
  extras: { holesCount: 0, holesPriceMinor: null, cornersCount: 0, cornersPriceMinor: null, cutsCount: 0, cutsPriceMinor: null },
};

const RUB_PRICES: PriceMap = emptyPrices(
  ["plaster-mix-bag", 65000], // 650 RUB per 30 kg bag
  ["tile-floor-box", 180000], // 1 800 RUB per box
  ["glue-bag", 60000], // 600 RUB per 25 kg
  ["grout-pack", 50000], // 500 RUB per 2 kg
);

describe("FIN-T05: project summary in RUB through estimateFromRecords", () => {
  const tileRoom = metricRoom("p-ru", "Room 2", "6", "4", "2.5"); // floor 24 m²
  const manualRoom = metricRoom("p-ru", "Room 3", "3", "3", "2.5");

  // Room 1 needs wallNet 24 m²: P = 2 × (4 + 2), H = 2 → 24 m² exactly.
  const plasterRoom24 = metricRoom("p-ru", "Room 1", "4", "2", "2");

  const manualEdits: ManualEditData[] = [
    // The zero-rate plaster work bills nothing itself; its incomplete labor
    // line is suppressed (F-11) and the manual line carries the 2 050 RUB.
    {
      kind: "suppress",
      slotKey: "pl.labor",
    },
    {
      kind: "manual",
      slotKey: "manual-1",
      label: "Manual work",
      groupId: "LABOR",
      qty: "1",
      unit: "pcs",
      unitPriceMinor: 205000, // 2 050 RUB
    },
  ];

  /** Zero-output plaster params: only the manual line is billed in room 3. */
  const MANUAL_ONLY_PARAMS = { ...PL_T01_PARAMS, rateKgPerM2PerMm: "0", laborRatePerM2Minor: null };

  const deliveryLine: EstimateLine = {
    slotKey: "delivery.object",
    groupId: "DELIVERY",
    labelKey: "line.plaster.delivery",
    qtyExact: null,
    unit: "",
    packs: null,
    unitPriceExact: null,
    amountMinor: 150000n, // 1 500 RUB
    status: "complete",
    trace: [],
  };

  it("rooms produce PL-T01 = 37 950 and TI-T01 = 61 000 RUB", () => {
    const plaster = estimateFromRecords(plasterRoom24, PL_T01_PARAMS, [], RUB_PRICES);
    expect(plaster.summary.docNetMinor).toBe(3795000n); // 37 950 RUB

    const tile = estimateFromRecords(tileRoom, TI_T01_PARAMS, [], RUB_PRICES);
    expect(tile.summary.docNetMinor).toBe(6100000n); // 61 000 RUB
  });

  it("document summary: 102 500 − 5% = 97 375 RUB with delivery, tax/markup off", () => {
    const plaster = estimateFromRecords(plasterRoom24, PL_T01_PARAMS, [], RUB_PRICES);
    const tile = estimateFromRecords(tileRoom, TI_T01_PARAMS, [], RUB_PRICES);
    const manual = estimateFromRecords(manualRoom, MANUAL_ONLY_PARAMS, manualEdits, RUB_PRICES);

    const allLines: EstimateLine[] = [
      ...plaster.effective,
      ...tile.effective,
      ...manual.effective,
      deliveryLine,
    ];
    const doc = summarizeEstimate(allLines, {
      uplift: { mode: "NONE", percent: fromInt(0n) },
      discount: { mode: "PERCENT", value: fromInt(5n) },
      tax: { type: "VAT", mode: "NONE", ratePct: null },
    });
    expect(doc.subtotalMinor).toBe(10250000n); // 102 500 RUB
    expect(doc.discountTotalMinor).toBe(512500n); // 5 125 RUB
    expect(doc.docNetMinor).toBe(9737500n); // 97 375 RUB
    expect(doc.totalMinor).toBe(9737500n);
  });

  it("the discount allocates across rooms without re-rounding", () => {
    const plaster = estimateFromRecords(plasterRoom24, PL_T01_PARAMS, [], RUB_PRICES);
    const tile = estimateFromRecords(tileRoom, TI_T01_PARAMS, [], RUB_PRICES);
    const manual = estimateFromRecords(manualRoom, MANUAL_ONLY_PARAMS, manualEdits, RUB_PRICES);
    // Document-level allocation needs unique line ids: slotKeys repeat across
    // works, so each work's lines are namespaced by its room (TZ §6.2 lineId).
    const namespaced = (prefix: string, lines: readonly EstimateLine[]): EstimateLine[] =>
      lines.map((l) => ({ ...l, slotKey: `${prefix}:${l.slotKey}` }));
    const all: EstimateLine[] = [
      ...namespaced("r1", plaster.effective),
      ...namespaced("r2", tile.effective),
      ...namespaced("r3", manual.effective),
      deliveryLine,
    ];
    const discount = applyDocumentDiscount(
      all.filter((l) => l.amountMinor !== null).map((l) => ({ id: l.slotKey, weight: { n: l.amountMinor ?? 0n, d: 1n } })),
      { mode: "PERCENT", value: fromInt(5n) },
    );
    const sum = [...discount.perLine.values()].reduce((a, b) => a + b, 0n);
    expect(sum).toBe(512500n);
  });
});

// ---------------------------------------------------------------------------
// FIN-T01..T03 as UI-level scenarios in RUB
// ---------------------------------------------------------------------------

function line(id: string, groupId: EstimateLine["groupId"], amountMinor: bigint): EstimateLine {
  return {
    slotKey: id,
    groupId,
    labelKey: id,
    qtyExact: null,
    unit: "",
    packs: null,
    unitPriceExact: null,
    amountMinor,
    status: "complete",
    trace: [],
  };
}

const NONE_ADJ: DocumentAdjustments = {
  uplift: { mode: "NONE", percent: fromInt(0n) },
  discount: { mode: "NONE", value: fromInt(0n) },
};

describe("FIN-T01: markup/margin scenarios on 12.5 h × 800 RUB", () => {
  const labor = [line("labor", "LABOR", 1000000n)]; // 10 000 RUB

  it("15% overhead → 11 500 RUB", () => {
    const s = summarizeEstimate(labor, { ...NONE_ADJ, uplift: { mode: "MARKUP", percent: fromInt(15n) } });
    expect(s.docNetMinor).toBe(1150000n);
  });

  it("markup 20% on the 11 500 base → 13 800 RUB", () => {
    const withOverhead = [line("labor", "LABOR", 1150000n)];
    const s = summarizeEstimate(withOverhead, { ...NONE_ADJ, uplift: { mode: "MARKUP", percent: fromInt(20n) } });
    expect(s.docNetMinor).toBe(1380000n);
  });

  it("margin 20% instead of markup → 14 375 RUB", () => {
    const withOverhead = [line("labor", "LABOR", 1150000n)];
    const s = summarizeEstimate(withOverhead, { ...NONE_ADJ, uplift: { mode: "MARGIN", percent: fromInt(20n) } });
    expect(s.docNetMinor).toBe(1437500n);
  });

  it("zero overhead → 10 000 RUB", () => {
    const s = summarizeEstimate(labor, NONE_ADJ);
    expect(s.docNetMinor).toBe(1000000n);
  });
});

describe("FIN-T02: half-up money in minor units (RUB)", () => {
  it("2.55 × 1.03 RUB → 2.63 RUB; 0.5 × 0.01 → 0.01", () => {
    expect(lineGrossMinor(fromDecimalString("2.55"), 103n)).toBe(263n);
    expect(lineGrossMinor(fromDecimalString("0.5"), 1n)).toBe(1n);
  });

  it("17 550.45 RUB keeps the kopecks", () => {
    expect(lineGrossMinor(fromDecimalString("1"), 1755045n)).toBe(1755045n);
  });

  it("two separate 0.005 results give 0.02, not 0.01", () => {
    const a = lineGrossMinor(fromDecimalString("0.5"), 1n);
    const b = lineGrossMinor(fromDecimalString("0.5"), 1n);
    expect(a + b).toBe(2n);
  });
});

describe("FIN-T03: fixed 0.02 RUB discount over three equal 0.01 lines", () => {
  const discount = applyDocumentDiscount(
    [
      { id: "A", weight: { n: 1n, d: 1n } },
      { id: "B", weight: { n: 1n, d: 1n } },
      { id: "C", weight: { n: 1n, d: 1n } },
    ],
    // FIXED discount values are minor units (2 minor = 0.02 RUB).
    { mode: "FIXED", value: fromInt(2n) },
  );

  it("A=0, B=0, C=0.01 after the discount; the discount sums to exactly 0.02", () => {
    const after = (id: string): bigint => 1n - (discount.perLine.get(id) ?? 0n);
    expect(after("A")).toBe(0n);
    expect(after("B")).toBe(0n);
    expect(after("C")).toBe(1n); // 0.01 RUB
    const sum = [...discount.perLine.values()].reduce((a, b) => a + b, 0n);
    expect(sum).toBe(2n);
  });
});

// ---------------------------------------------------------------------------
// Project regional snapshot (REG-DATA, F-14): settings affect new projects only
// ---------------------------------------------------------------------------

describe("project snapshot: region, currency, units and tax copied at creation", () => {
  it("newProject copies the UA profile: UAH, metric, uk-UA, VAT, NONE start", () => {
    const p = newProject("UA project", null, "UA");
    expect(p).toMatchObject({
      region: "UA",
      currency: "UAH",
      unitSystem: "metric",
      formatLocale: "uk-UA",
      taxType: "VAT",
      taxMode: "NONE",
      taxRatePct: null,
    });
    expect(p.regionProfileVersion).toBe(regionProfile("UA") ? p.regionProfileVersion : "");
    expect(p.regionProfileVersion.length).toBeGreaterThan(0);
  });

  it("a settings region change affects NEW projects; a saved project keeps its snapshot", async () => {
    await saveAppSettings({ region: "UA", uiLanguage: "en-US" });
    const uaProjectId = await createProject("Kyiv flat", null);
    const uaProject = await db.projects.get(uaProjectId);
    expect(uaProject?.currency).toBe("UAH");
    expect(uaProject?.region).toBe("UA");

    // The region changes in settings — the existing project is untouched.
    await saveAppSettings({ region: "PL", uiLanguage: "en-US" });
    const plProjectId = await createProject("Warsaw flat", null);
    const plProject = await db.projects.get(plProjectId);
    expect(plProject?.currency).toBe("PLN");
    expect(plProject?.region).toBe("PL");

    const reloadedUa = await db.projects.get(uaProjectId);
    expect(reloadedUa).toEqual(uaProject); // no mutation, no currency rewrite
  });

  it("the default settings region is US (F-14: a new device starts US)", async () => {
    // Fresh-device state: no appSettings record has ever been written.
    await db.settings.delete("appSettings");
    const settings = await loadAppSettings();
    expect(settings.region).toBe("US");
    expect(settings.uiLanguage).toBe("en-US");
  });

  it("REG-T-RU: changing the rate in settings does not change a saved project's tax", async () => {
    const id = await createProject("Moscow job", null);
    const before = await db.projects.get(id);
    await saveAppSettings({ region: "RU", uiLanguage: "en-US" });
    const after = await db.projects.get(id);
    expect(after).toEqual(before);
    expect(after?.taxRatePct).toBeNull(); // the rate lives in the project, set by the user
  });
});
