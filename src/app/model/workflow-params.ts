/**
 * Stored work parameters (JSON-shaped, all decimal strings — never floats):
 * parameter types, per-unit-system defaults, safe re-typing of the stored
 * JSON payload (unknown fields fall back to defaults) and the shared decimal
 * parsing helpers. `rat`/`ratOr` are internal cross-domain helpers — the
 * barrel does not re-export them.
 */

import { type Rat, div, fromInt, mul, ZERO } from "../../core/rational";
import { RAT_FACTORS, lengthToM, parseUserNumber } from "../../core/units";
import type { UnitSystem } from "../../data/regions";

// ---------------------------------------------------------------------------
// Stored work parameters (JSON-shaped, all decimal strings — never floats)
// ---------------------------------------------------------------------------

export interface PrimerParams {
  enabled: boolean;
  /** gal per 100 ft² per layer; decimal string. */
  rateGalPer100Ft2: string;
  layers: number;
  /** Package size, L. */
  packL: string;
}

export interface BeaconsParams {
  enabled: boolean;
  /** Spacing between beacon lines, inches. */
  stepIn: string;
  /** One beacon length, feet. */
  lengthFt: string;
  reservePct: string;
  /** Manual piece count override (area-only input, TZ §5.1). */
  manualCount: number | null;
}

export interface MeshParams {
  enabled: boolean;
  reservePct: string;
  /** Roll coverage, ft². */
  rollAreaFt2: string;
}

export interface DeliveryParams {
  enabled: boolean;
  amountMinor: number | null;
}

export interface LiftingParams {
  enabled: boolean;
  mode: "FIXED" | "PER_BAG";
  amountMinor: number | null;
  pricePerBagMinor: number | null;
}

export interface AdjustmentsParams {
  upliftMode: "NONE" | "MARKUP" | "MARGIN";
  upliftPct: string;
  discountMode: "NONE" | "FIXED" | "PERCENT";
  /** Percent for PERCENT mode, minor units for FIXED. */
  discountValue: string;
}

// ---------------------------------------------------------------------------
// Work parameters per unit system (F-14): the two variants store values in
// the project's display units. All money fields are integer minor units and
// are unit-system independent; the labor rate is per ft² (imperial) or per
// m² (metric).
// ---------------------------------------------------------------------------

export interface ImperialPrimerParams {
  enabled: boolean;
  /** gal per 100 ft² per layer; decimal string. */
  rateGalPer100Ft2: string;
  layers: number;
  /** Package size, L. */
  packL: string;
}

export interface MetricPrimerParams {
  enabled: boolean;
  /** L per m² per layer; decimal string. */
  rateLPerM2: string;
  layers: number;
  /** Package size, L. */
  packL: string;
}

export interface ImperialBeaconsParams {
  enabled: boolean;
  /** Spacing between beacon lines, inches. */
  stepIn: string;
  /** One beacon length, feet. */
  lengthFt: string;
  reservePct: string;
  /** Manual piece count override (area-only input, TZ §5.1). */
  manualCount: number | null;
}

export interface MetricBeaconsParams {
  enabled: boolean;
  /** Spacing between beacon lines, metres. */
  stepM: string;
  /** One beacon length, metres. */
  lengthM: string;
  reservePct: string;
  manualCount: number | null;
}

export interface ImperialMeshParams {
  enabled: boolean;
  reservePct: string;
  /** Roll coverage, ft². */
  rollAreaFt2: string;
}

export interface MetricMeshParams {
  enabled: boolean;
  reservePct: string;
  /** Roll coverage, m². */
  rollAreaM2: string;
}

export interface ImperialPlasterParams {
  kind: "PL";
  unitSystem: "imperial";
  thicknessIn: string;
  layers: number;
  rateLbPerFt2PerIn: string;
  bagLb: string;
  reservePct: string;
  /** Labor rate, minor units per ft². */
  laborRatePerSqftMinor: number | null;
  laborCoef: string;
  primer: ImperialPrimerParams;
  beacons: ImperialBeaconsParams;
  mesh: ImperialMeshParams;
  delivery: DeliveryParams;
  lifting: LiftingParams;
}

export interface MetricPlasterParams {
  kind: "PL";
  unitSystem: "metric";
  /** One layer thickness, mm. */
  thicknessMm: string;
  layers: number;
  /** Manufacturer rate, kg/(m²·mm). */
  rateKgPerM2PerMm: string;
  /** Bag size, kg. */
  bagKg: string;
  reservePct: string;
  /** Labor rate, minor units per m². */
  laborRatePerM2Minor: number | null;
  laborCoef: string;
  primer: MetricPrimerParams;
  beacons: MetricBeaconsParams;
  mesh: MetricMeshParams;
  delivery: DeliveryParams;
  lifting: LiftingParams;
}

export type PlasterParams = ImperialPlasterParams | MetricPlasterParams;

export interface ImperialTileSurfaceParams {
  enabled: boolean;
  /** Box coverage, ft². */
  boxAreaFt2: string;
  /** Square tile side, inches (piece estimate). */
  sideIn: string;
  wastePct: string;
  glueEnabled: boolean;
  /** Adhesive rate, lb per ft². */
  glueRateLbPerFt2: string;
  glueLayers: number;
  glueBagLb: string;
  /** Labor rate, minor units per ft². */
  laborRatePerSqftMinor: number | null;
}

export interface MetricTileSurfaceParams {
  enabled: boolean;
  /** Box coverage, m². */
  boxAreaM2: string;
  /** Square tile side, mm (piece estimate). */
  sideMm: string;
  wastePct: string;
  glueEnabled: boolean;
  /** Adhesive rate, kg per m². */
  glueRateKgPerM2: string;
  glueLayers: number;
  glueBagKg: string;
  /** Labor rate, minor units per m². */
  laborRatePerM2Minor: number | null;
}

export interface ImperialGroutParams {
  enabled: boolean;
  mode: "GEO" | "RATE";
  /** Joint width / depth, inches (converted to mm exactly). */
  jointWidthIn: string;
  jointDepthIn: string;
  /** kg of product per litre of filled joint (datasheet/trial value). */
  yieldKgPerL: string;
  /** RATE mode: kg per m². */
  rateKgPerM2: string;
  /** Pack size, lb. */
  packLb: string;
  reservePct: string;
}

export interface MetricGroutParams {
  enabled: boolean;
  mode: "GEO" | "RATE";
  /** Joint width / depth, mm. */
  jointWidthMm: string;
  jointDepthMm: string;
  yieldKgPerL: string;
  rateKgPerM2: string;
  /** Pack size, kg. */
  packKg: string;
  reservePct: string;
}

export interface TileExtrasParams {
  holesCount: number;
  holesPriceMinor: number | null;
  cornersCount: number;
  cornersPriceMinor: number | null;
  cutsCount: number;
  cutsPriceMinor: number | null;
}

export interface ImperialTileParams {
  kind: "TI";
  unitSystem: "imperial";
  floor: ImperialTileSurfaceParams;
  walls: ImperialTileSurfaceParams;
  grout: ImperialGroutParams;
  extras: TileExtrasParams;
}

export interface MetricTileParams {
  kind: "TI";
  unitSystem: "metric";
  floor: MetricTileSurfaceParams;
  walls: MetricTileSurfaceParams;
  grout: MetricGroutParams;
  extras: TileExtrasParams;
}

export type TileParams = ImperialTileParams | MetricTileParams;

/**
 * Paint rate mode (TZ §5.4): COVERAGE — surface per volume (ft²/gal, m²/L,
 * litres = A×coats/coverage); CONSUMPTION — volume per surface (gal/100 ft²,
 * L/m², litres = A×coats×rate). Only the selected mode applies.
 */
export type PaintRateModeParams = "COVERAGE" | "CONSUMPTION";

export interface ImperialPaintParams {
  kind: "PA";
  unitSystem: "imperial";
  wallsEnabled: boolean;
  ceilingEnabled: boolean;
  /** Integer 0..30; 0 = paint off (primer-only job). */
  paintCoats: number;
  paintRateMode: PaintRateModeParams;
  /** COVERAGE mode: sq ft per US gal per coat. */
  paintCoverageFt2PerGal: string;
  /** CONSUMPTION mode: gal per 100 ft² per coat. */
  paintGalPer100Ft2: string;
  /** Can size, US gal. */
  paintPackGal: string;
  /** Field 0..100; default 0 (TZ §5.4). */
  paintReservePct: string;
  /** Labor rate per sq ft per finished cycle; null = not priced (no line). */
  paintLaborRatePerSqftMinor: number | null;
  primerEnabled: boolean;
  /** Primer rate, gal per 100 ft² per layer. */
  primerGalPer100Ft2: string;
  primerLayers: number;
  /** Primer package size, US gal. */
  primerPackGal: string;
  /** Field 0..100; default 0 (TZ §5.4). */
  primerReservePct: string;
  primerLaborRatePerSqftMinor: number | null;
  puttyEnabled: boolean;
  /** Putty rate, lb per ft² per layer. */
  puttyRateLbPerFt2: string;
  puttyLayers: number;
  puttyBagLb: string;
  puttyReservePct: string;
  puttyLaborRatePerSqftMinor: number | null;
}

export interface MetricPaintParams {
  kind: "PA";
  unitSystem: "metric";
  wallsEnabled: boolean;
  ceilingEnabled: boolean;
  /** Integer 0..30; 0 = paint off (primer-only job). */
  paintCoats: number;
  paintRateMode: PaintRateModeParams;
  /** COVERAGE mode: m² per L per coat. */
  paintCoverageM2PerL: string;
  /** CONSUMPTION mode: L per m² per coat. */
  paintLPerM2: string;
  /** Can size, L. */
  paintPackL: string;
  /** Field 0..100; default 0 (TZ §5.4). */
  paintReservePct: string;
  /** Labor rate per m² per finished cycle; null = not priced (no line). */
  paintLaborRatePerM2Minor: number | null;
  primerEnabled: boolean;
  /** Primer rate, L per m² per layer. */
  primerLPerM2: string;
  primerLayers: number;
  /** Primer package size, L. */
  primerPackL: string;
  /** Field 0..100; default 0 (TZ §5.4). */
  primerReservePct: string;
  primerLaborRatePerM2Minor: number | null;
  puttyEnabled: boolean;
  /** Putty rate, kg per m² per layer. */
  puttyRateKgPerM2: string;
  puttyLayers: number;
  puttyBagKg: string;
  puttyReservePct: string;
  puttyLaborRatePerM2Minor: number | null;
}

export type PaintParams = ImperialPaintParams | MetricPaintParams;

export type WorkParams = PlasterParams | TileParams | PaintParams;

export const DEFAULT_PLASTER_PARAMS: ImperialPlasterParams = {
  kind: "PL",
  unitSystem: "imperial",
  thicknessIn: "0.5",
  layers: 1,
  rateLbPerFt2PerIn: "8",
  bagLb: "50",
  reservePct: "10",
  laborRatePerSqftMinor: 325,
  laborCoef: "1",
  primer: { enabled: false, rateGalPer100Ft2: "0.5", layers: 1, packL: "5" },
  beacons: { enabled: false, stepIn: "36", lengthFt: "8", reservePct: "0", manualCount: null },
  mesh: { enabled: false, reservePct: "0", rollAreaFt2: "75" },
  delivery: { enabled: false, amountMinor: null },
  lifting: { enabled: false, mode: "FIXED", amountMinor: null, pricePerBagMinor: null },
};

/** Metric plaster defaults: a 10 mm layer at the PL-T05-UA test norm. */
export const DEFAULT_PLASTER_PARAMS_METRIC: MetricPlasterParams = {
  kind: "PL",
  unitSystem: "metric",
  thicknessMm: "10",
  layers: 1,
  rateKgPerM2PerMm: "1.2",
  bagKg: "25",
  reservePct: "10",
  laborRatePerM2Minor: null,
  laborCoef: "1",
  primer: { enabled: false, rateLPerM2: "0.15", layers: 1, packL: "5" },
  beacons: { enabled: false, stepM: "1.5", lengthM: "3", reservePct: "0", manualCount: null },
  mesh: { enabled: false, reservePct: "0", rollAreaM2: "10" },
  delivery: { enabled: false, amountMinor: null },
  lifting: { enabled: false, mode: "FIXED", amountMinor: null, pricePerBagMinor: null },
};

export const DEFAULT_TILE_PARAMS: ImperialTileParams = {
  kind: "TI",
  unitSystem: "imperial",
  floor: {
    enabled: false,
    boxAreaFt2: "15",
    sideIn: "12",
    wastePct: "15",
    glueEnabled: true,
    glueRateLbPerFt2: "0.5",
    glueLayers: 1,
    glueBagLb: "50",
    laborRatePerSqftMinor: 450,
  },
  walls: {
    enabled: false,
    boxAreaFt2: "12",
    sideIn: "8",
    wastePct: "15",
    glueEnabled: true,
    glueRateLbPerFt2: "0.5",
    glueLayers: 1,
    glueBagLb: "50",
    laborRatePerSqftMinor: 500,
  },
  grout: {
    enabled: true,
    mode: "GEO",
    jointWidthIn: "0.125",
    jointDepthIn: "0.3125",
    yieldKgPerL: "1.6",
    rateKgPerM2: "0.5",
    packLb: "5",
    reservePct: "0",
  },
  extras: { holesCount: 0, holesPriceMinor: 1500, cornersCount: 0, cornersPriceMinor: 800, cutsCount: 0, cutsPriceMinor: 2500 },
};

/** Metric tile defaults: a 600×600 mm tile, 1.44 m² box (TI-T06-PL shape). */
export const DEFAULT_TILE_PARAMS_METRIC: MetricTileParams = {
  kind: "TI",
  unitSystem: "metric",
  floor: {
    enabled: false,
    boxAreaM2: "1.44",
    sideMm: "600",
    wastePct: "15",
    glueEnabled: true,
    glueRateKgPerM2: "4",
    glueLayers: 1,
    glueBagKg: "25",
    laborRatePerM2Minor: null,
  },
  walls: {
    enabled: false,
    boxAreaM2: "1.44",
    sideMm: "200",
    wastePct: "15",
    glueEnabled: true,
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

/**
 * US paint defaults: 2 coats at 350 sq ft/US gal per coat (PA-T03-US rate
 * shape), 1 US gal can; primer at ≈300 sq ft/gal → 0.33 gal/100 ft² per layer.
 * Demo consumption values — starting configurations to verify against
 * manufacturer datasheets, never building norms.
 */
export const DEFAULT_PAINT_PARAMS: ImperialPaintParams = {
  kind: "PA",
  unitSystem: "imperial",
  wallsEnabled: true,
  ceilingEnabled: false,
  paintCoats: 2,
  paintRateMode: "COVERAGE",
  paintCoverageFt2PerGal: "350",
  paintGalPer100Ft2: "0.57",
  paintPackGal: "1",
  paintReservePct: "0",
  paintLaborRatePerSqftMinor: 125,
  primerEnabled: false,
  primerGalPer100Ft2: "0.33",
  primerLayers: 1,
  primerPackGal: "1",
  primerReservePct: "0",
  primerLaborRatePerSqftMinor: null,
  puttyEnabled: false,
  puttyRateLbPerFt2: "0.25",
  puttyLayers: 1,
  puttyBagLb: "44",
  puttyReservePct: "0",
  puttyLaborRatePerSqftMinor: null,
};

/** Metric paint defaults: 0.1 L/m² per coat (PA-T01 rate shape), 5 L can;
 * putty 1.2 kg/m² per layer in 20 kg bags (SH-T01 rate shape). Demo
 * consumption values — starting configurations to verify against
 * manufacturer datasheets, never building norms. */
export const DEFAULT_PAINT_PARAMS_METRIC: MetricPaintParams = {
  kind: "PA",
  unitSystem: "metric",
  wallsEnabled: true,
  ceilingEnabled: false,
  paintCoats: 2,
  paintRateMode: "CONSUMPTION",
  paintCoverageM2PerL: "10",
  paintLPerM2: "0.1",
  paintPackL: "5",
  paintReservePct: "0",
  paintLaborRatePerM2Minor: null,
  primerEnabled: false,
  primerLPerM2: "0.12",
  primerLayers: 1,
  primerPackL: "3",
  primerReservePct: "0",
  primerLaborRatePerM2Minor: null,
  puttyEnabled: false,
  puttyRateKgPerM2: "1.2",
  puttyLayers: 1,
  puttyBagKg: "20",
  puttyReservePct: "0",
  puttyLaborRatePerM2Minor: null,
};

const DEFAULT_ADJUSTMENTS: AdjustmentsParams = {
  upliftMode: "NONE",
  upliftPct: "0",
  discountMode: "NONE",
  discountValue: "0",
};

function str(raw: unknown, fallback: string): string {
  return typeof raw === "string" && raw !== "" ? raw : fallback;
}

function num(raw: unknown, fallback: number): number {
  return typeof raw === "number" && Number.isFinite(raw) ? raw : fallback;
}

function optMinor(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : null;
}

/** Unit system of a stored params JSON; imperial for legacy records. */
export function unitSystemOfRaw(raw: Record<string, unknown>): UnitSystem {
  return raw["unitSystem"] === "metric" ? "metric" : "imperial";
}

/** Safe re-typing of the JSON record payload; unknown fields fall back to defaults. */
export function readWorkParams(raw: Record<string, unknown>, unitSystem: UnitSystem = "imperial"): WorkParams {
  if (raw["kind"] === "TI") return readTileParams(raw, unitSystem);
  if (raw["kind"] === "PA") return readPaintParams(raw, unitSystem);
  return readPlasterParams(raw, unitSystem);
}

export function readPaintParams(raw: Record<string, unknown>, unitSystem: UnitSystem = "imperial"): PaintParams {
  return unitSystem === "metric" ? readMetricPaintParams(raw) : readImperialPaintParams(raw);
}

function paintRateMode(raw: Record<string, unknown>, fallback: PaintRateModeParams): PaintRateModeParams {
  return raw["paintRateMode"] === "CONSUMPTION" ? "CONSUMPTION" : raw["paintRateMode"] === "COVERAGE" ? "COVERAGE" : fallback;
}

function readImperialPaintParams(raw: Record<string, unknown>): ImperialPaintParams {
  const d = DEFAULT_PAINT_PARAMS;
  return {
    kind: "PA",
    unitSystem: "imperial",
    wallsEnabled: raw["wallsEnabled"] !== false,
    ceilingEnabled: raw["ceilingEnabled"] === true,
    paintCoats: Math.min(30, Math.max(0, Math.trunc(num(raw["paintCoats"], d.paintCoats)))),
    paintRateMode: paintRateMode(raw, d.paintRateMode),
    paintCoverageFt2PerGal: str(raw["paintCoverageFt2PerGal"], d.paintCoverageFt2PerGal),
    paintGalPer100Ft2: str(raw["paintGalPer100Ft2"], d.paintGalPer100Ft2),
    paintPackGal: str(raw["paintPackGal"], d.paintPackGal),
    paintReservePct: str(raw["paintReservePct"], d.paintReservePct),
    paintLaborRatePerSqftMinor: optMinor(raw["paintLaborRatePerSqftMinor"]),
    primerEnabled: raw["primerEnabled"] === true,
    primerGalPer100Ft2: str(raw["primerGalPer100Ft2"], d.primerGalPer100Ft2),
    primerLayers: Math.min(30, Math.max(0, Math.trunc(num(raw["primerLayers"], d.primerLayers)))),
    primerPackGal: str(raw["primerPackGal"], d.primerPackGal),
    primerReservePct: str(raw["primerReservePct"], d.primerReservePct),
    primerLaborRatePerSqftMinor: optMinor(raw["primerLaborRatePerSqftMinor"]),
    puttyEnabled: raw["puttyEnabled"] === true,
    puttyRateLbPerFt2: str(raw["puttyRateLbPerFt2"], d.puttyRateLbPerFt2),
    puttyLayers: Math.min(30, Math.max(0, Math.trunc(num(raw["puttyLayers"], d.puttyLayers)))),
    puttyBagLb: str(raw["puttyBagLb"], d.puttyBagLb),
    puttyReservePct: str(raw["puttyReservePct"], d.puttyReservePct),
    puttyLaborRatePerSqftMinor: optMinor(raw["puttyLaborRatePerSqftMinor"]),
  };
}

function readMetricPaintParams(raw: Record<string, unknown>): MetricPaintParams {
  const d = DEFAULT_PAINT_PARAMS_METRIC;
  return {
    kind: "PA",
    unitSystem: "metric",
    wallsEnabled: raw["wallsEnabled"] !== false,
    ceilingEnabled: raw["ceilingEnabled"] === true,
    paintCoats: Math.min(30, Math.max(0, Math.trunc(num(raw["paintCoats"], d.paintCoats)))),
    paintRateMode: paintRateMode(raw, d.paintRateMode),
    paintCoverageM2PerL: str(raw["paintCoverageM2PerL"], d.paintCoverageM2PerL),
    paintLPerM2: str(raw["paintLPerM2"], d.paintLPerM2),
    paintPackL: str(raw["paintPackL"], d.paintPackL),
    paintReservePct: str(raw["paintReservePct"], d.paintReservePct),
    paintLaborRatePerM2Minor: optMinor(raw["paintLaborRatePerM2Minor"]),
    primerEnabled: raw["primerEnabled"] === true,
    primerLPerM2: str(raw["primerLPerM2"], d.primerLPerM2),
    primerLayers: Math.min(30, Math.max(0, Math.trunc(num(raw["primerLayers"], d.primerLayers)))),
    primerPackL: str(raw["primerPackL"], d.primerPackL),
    primerReservePct: str(raw["primerReservePct"], d.primerReservePct),
    primerLaborRatePerM2Minor: optMinor(raw["primerLaborRatePerM2Minor"]),
    puttyEnabled: raw["puttyEnabled"] === true,
    puttyRateKgPerM2: str(raw["puttyRateKgPerM2"], d.puttyRateKgPerM2),
    puttyLayers: Math.min(30, Math.max(0, Math.trunc(num(raw["puttyLayers"], d.puttyLayers)))),
    puttyBagKg: str(raw["puttyBagKg"], d.puttyBagKg),
    puttyReservePct: str(raw["puttyReservePct"], d.puttyReservePct),
    puttyLaborRatePerM2Minor: optMinor(raw["puttyLaborRatePerM2Minor"]),
  };
}

export function readPlasterParams(raw: Record<string, unknown>, unitSystem: UnitSystem = "imperial"): PlasterParams {
  return unitSystem === "metric" ? readMetricPlasterParams(raw) : readImperialPlasterParams(raw);
}

function readImperialPlasterParams(raw: Record<string, unknown>): ImperialPlasterParams {
  const d = DEFAULT_PLASTER_PARAMS;
  const primer = raw["primer"] ?? {};
  const beacons = raw["beacons"] ?? {};
  const mesh = raw["mesh"] ?? {};
  const delivery = raw["delivery"] ?? {};
  const lifting = raw["lifting"] ?? {};
  const p = primer as Record<string, unknown>;
  const b = beacons as Record<string, unknown>;
  const m = mesh as Record<string, unknown>;
  const del = delivery as Record<string, unknown>;
  const lif = lifting as Record<string, unknown>;
  const manualCount = typeof b["manualCount"] === "number" && b["manualCount"] > 0 ? b["manualCount"] : null;
  return {
    kind: "PL",
    unitSystem: "imperial",
    thicknessIn: str(raw["thicknessIn"], d.thicknessIn),
    layers: Math.min(30, Math.max(1, Math.trunc(num(raw["layers"], d.layers)))),
    rateLbPerFt2PerIn: str(raw["rateLbPerFt2PerIn"], d.rateLbPerFt2PerIn),
    bagLb: str(raw["bagLb"], d.bagLb),
    reservePct: str(raw["reservePct"], d.reservePct),
    laborRatePerSqftMinor: optMinor(raw["laborRatePerSqftMinor"]),
    laborCoef: str(raw["laborCoef"], d.laborCoef),
    primer: {
      enabled: p["enabled"] === true,
      rateGalPer100Ft2: str(p["rateGalPer100Ft2"], d.primer.rateGalPer100Ft2),
      layers: Math.max(1, Math.trunc(num(p["layers"], d.primer.layers))),
      packL: str(p["packL"], d.primer.packL),
    },
    beacons: {
      enabled: b["enabled"] === true,
      stepIn: str(b["stepIn"], d.beacons.stepIn),
      lengthFt: str(b["lengthFt"], d.beacons.lengthFt),
      reservePct: str(b["reservePct"], d.beacons.reservePct),
      manualCount,
    },
    mesh: {
      enabled: m["enabled"] === true,
      reservePct: str(m["reservePct"], d.mesh.reservePct),
      rollAreaFt2: str(m["rollAreaFt2"], d.mesh.rollAreaFt2),
    },
    delivery: { enabled: del["enabled"] === true, amountMinor: optMinor(del["amountMinor"]) },
    lifting: {
      enabled: lif["enabled"] === true,
      mode: lif["mode"] === "PER_BAG" ? "PER_BAG" : "FIXED",
      amountMinor: optMinor(lif["amountMinor"]),
      pricePerBagMinor: optMinor(lif["pricePerBagMinor"]),
    },
  };
}

function readMetricPlasterParams(raw: Record<string, unknown>): MetricPlasterParams {
  const d = DEFAULT_PLASTER_PARAMS_METRIC;
  const primer = raw["primer"] ?? {};
  const beacons = raw["beacons"] ?? {};
  const mesh = raw["mesh"] ?? {};
  const delivery = raw["delivery"] ?? {};
  const lifting = raw["lifting"] ?? {};
  const p = primer as Record<string, unknown>;
  const b = beacons as Record<string, unknown>;
  const m = mesh as Record<string, unknown>;
  const del = delivery as Record<string, unknown>;
  const lif = lifting as Record<string, unknown>;
  const manualCount = typeof b["manualCount"] === "number" && b["manualCount"] > 0 ? b["manualCount"] : null;
  return {
    kind: "PL",
    unitSystem: "metric",
    thicknessMm: str(raw["thicknessMm"], d.thicknessMm),
    layers: Math.min(30, Math.max(1, Math.trunc(num(raw["layers"], d.layers)))),
    rateKgPerM2PerMm: str(raw["rateKgPerM2PerMm"], d.rateKgPerM2PerMm),
    bagKg: str(raw["bagKg"], d.bagKg),
    reservePct: str(raw["reservePct"], d.reservePct),
    laborRatePerM2Minor: optMinor(raw["laborRatePerM2Minor"]),
    laborCoef: str(raw["laborCoef"], d.laborCoef),
    primer: {
      enabled: p["enabled"] === true,
      rateLPerM2: str(p["rateLPerM2"], d.primer.rateLPerM2),
      layers: Math.max(1, Math.trunc(num(p["layers"], d.primer.layers))),
      packL: str(p["packL"], d.primer.packL),
    },
    beacons: {
      enabled: b["enabled"] === true,
      stepM: str(b["stepM"], d.beacons.stepM),
      lengthM: str(b["lengthM"], d.beacons.lengthM),
      reservePct: str(b["reservePct"], d.beacons.reservePct),
      manualCount,
    },
    mesh: {
      enabled: m["enabled"] === true,
      reservePct: str(m["reservePct"], d.mesh.reservePct),
      rollAreaM2: str(m["rollAreaM2"], d.mesh.rollAreaM2),
    },
    delivery: { enabled: del["enabled"] === true, amountMinor: optMinor(del["amountMinor"]) },
    lifting: {
      enabled: lif["enabled"] === true,
      mode: lif["mode"] === "PER_BAG" ? "PER_BAG" : "FIXED",
      amountMinor: optMinor(lif["amountMinor"]),
      pricePerBagMinor: optMinor(lif["pricePerBagMinor"]),
    },
  };
}

function readImperialSurface(raw: Record<string, unknown>, d: ImperialTileSurfaceParams): ImperialTileSurfaceParams {
  return {
    enabled: raw["enabled"] === true,
    boxAreaFt2: str(raw["boxAreaFt2"], d.boxAreaFt2),
    sideIn: str(raw["sideIn"], d.sideIn),
    wastePct: str(raw["wastePct"], d.wastePct),
    glueEnabled: raw["glueEnabled"] !== false,
    glueRateLbPerFt2: str(raw["glueRateLbPerFt2"], d.glueRateLbPerFt2),
    glueLayers: Math.max(1, Math.trunc(num(raw["glueLayers"], d.glueLayers))),
    glueBagLb: str(raw["glueBagLb"], d.glueBagLb),
    laborRatePerSqftMinor: optMinor(raw["laborRatePerSqftMinor"]),
  };
}

function readMetricSurface(raw: Record<string, unknown>, d: MetricTileSurfaceParams): MetricTileSurfaceParams {
  return {
    enabled: raw["enabled"] === true,
    boxAreaM2: str(raw["boxAreaM2"], d.boxAreaM2),
    sideMm: str(raw["sideMm"], d.sideMm),
    wastePct: str(raw["wastePct"], d.wastePct),
    glueEnabled: raw["glueEnabled"] !== false,
    glueRateKgPerM2: str(raw["glueRateKgPerM2"], d.glueRateKgPerM2),
    glueLayers: Math.max(1, Math.trunc(num(raw["glueLayers"], d.glueLayers))),
    glueBagKg: str(raw["glueBagKg"], d.glueBagKg),
    laborRatePerM2Minor: optMinor(raw["laborRatePerM2Minor"]),
  };
}

export function readTileParams(raw: Record<string, unknown>, unitSystem: UnitSystem = "imperial"): TileParams {
  const d = DEFAULT_TILE_PARAMS;
  const dm = DEFAULT_TILE_PARAMS_METRIC;
  const extrasRaw = (raw["extras"] ?? {}) as Record<string, unknown>;
  const extras: TileExtrasParams = {
    holesCount: Math.max(0, Math.trunc(num(extrasRaw["holesCount"], d.extras.holesCount))),
    holesPriceMinor: optMinor(extrasRaw["holesPriceMinor"]),
    cornersCount: Math.max(0, Math.trunc(num(extrasRaw["cornersCount"], d.extras.cornersCount))),
    cornersPriceMinor: optMinor(extrasRaw["cornersPriceMinor"]),
    cutsCount: Math.max(0, Math.trunc(num(extrasRaw["cutsCount"], d.extras.cutsCount))),
    cutsPriceMinor: optMinor(extrasRaw["cutsPriceMinor"]),
  };
  if (unitSystem === "metric") {
    const floor = (raw["floor"] ?? {}) as Record<string, unknown>;
    const walls = (raw["walls"] ?? {}) as Record<string, unknown>;
    const g = (raw["grout"] ?? {}) as Record<string, unknown>;
    return {
      kind: "TI",
      unitSystem: "metric",
      floor: readMetricSurface(floor, dm.floor),
      walls: readMetricSurface(walls, dm.walls),
      grout: {
        enabled: g["enabled"] !== false,
        mode: g["mode"] === "RATE" ? "RATE" : "GEO",
        jointWidthMm: str(g["jointWidthMm"], dm.grout.jointWidthMm),
        jointDepthMm: str(g["jointDepthMm"], dm.grout.jointDepthMm),
        yieldKgPerL: str(g["yieldKgPerL"], dm.grout.yieldKgPerL),
        rateKgPerM2: str(g["rateKgPerM2"], dm.grout.rateKgPerM2),
        packKg: str(g["packKg"], dm.grout.packKg),
        reservePct: str(g["reservePct"], dm.grout.reservePct),
      },
      extras,
    };
  }
  const floor = (raw["floor"] ?? {}) as Record<string, unknown>;
  const walls = (raw["walls"] ?? {}) as Record<string, unknown>;
  const g = (raw["grout"] ?? {}) as Record<string, unknown>;
  return {
    kind: "TI",
    unitSystem: "imperial",
    floor: readImperialSurface(floor, d.floor),
    walls: readImperialSurface(walls, d.walls),
    grout: {
      enabled: g["enabled"] !== false,
      mode: g["mode"] === "RATE" ? "RATE" : "GEO",
      jointWidthIn: str(g["jointWidthIn"], d.grout.jointWidthIn),
      jointDepthIn: str(g["jointDepthIn"], d.grout.jointDepthIn),
      yieldKgPerL: str(g["yieldKgPerL"], d.grout.yieldKgPerL),
      rateKgPerM2: str(g["rateKgPerM2"], d.grout.rateKgPerM2),
      packLb: str(g["packLb"], d.grout.packLb),
      reservePct: str(g["reservePct"], d.grout.reservePct),
    },
    extras,
  };
}

export function readAdjustments(raw: Record<string, unknown>): AdjustmentsParams {
  const rawAdj = raw["adjustments"];
  const a = (rawAdj ?? {}) as Record<string, unknown>;
  const upliftMode = a["upliftMode"];
  const discountMode = a["discountMode"];
  return {
    upliftMode: upliftMode === "MARKUP" || upliftMode === "MARGIN" ? upliftMode : "NONE",
    upliftPct: str(a["upliftPct"], DEFAULT_ADJUSTMENTS.upliftPct),
    discountMode: discountMode === "FIXED" || discountMode === "PERCENT" ? discountMode : "NONE",
    discountValue: str(a["discountValue"], DEFAULT_ADJUSTMENTS.discountValue),
  };
}

// ---------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------

/** Parses a stored decimal string; an invalid stored value falls back to 0 —
 * records are written through parseUserNumber, so this only guards corrupt data. */
export function rat(raw: string): Rat {
  const parsed = parseUserNumber(raw, 6);
  return parsed.ok ? parsed.value : ZERO;
}

export function ratOr(raw: string, fallback: Rat): Rat {
  const parsed = parseUserNumber(raw, 6);
  return parsed.ok ? parsed.value : fallback;
}

/** Minor units per ft² → exact minor units per m² (rate conversion, exact). */
export function minorPerSqftToMinorPerM2(minorPerSqft: number): Rat {
  return div(fromInt(minorPerSqft), RAT_FACTORS.ft2ToM2);
}

/** lb/(ft²·in) → exact kg/(m²·mm): 1 in = 25.4 mm. */
export function rateLbFt2InToKgM2Mm(rate: Rat): Rat {
  const mmPerIn = mul(lengthToM(fromInt(1n), "in").si, fromInt(1000n));
  return div(mul(rate, RAT_FACTORS.lbToKg), mul(RAT_FACTORS.ft2ToM2, mmPerIn));
}

// ---------------------------------------------------------------------------
