/**
 * UI workflow over the calculation core — the single source of numbers for
 * every screen (TZ §12). No component recomputes anything: screens render
 * `computeWorkEstimate` output, and manual edits (F-11) transform core lines
 * into effective lines whose totals flow through the core summarizer.
 *
 * Unit policy (US/imperial market): room dims are entered in feet, openings
 * in inches, plaster thickness / beacon step in inches, rates in
 * lb/(sq ft·in) — every conversion goes through the exact factor table
 * (N-01); no decimal floats cross a money or dimension path.
 */

import {
  type CalcResult,
  type EstimateLine,
  type EstimateSummary,
  type PlasterInput,
  areaDisplay2,
  calculatePlaster,
  summarizeEstimate,
} from "../../core/calc";
import { calculateTile, type TileInput, type TileSurfaceInput } from "../../core/tile";
import { computeRoomGeometry, type RoomGeometry, type WallId } from "../../core/geometry";
import {
  type ExactQty,
  type Rat,
  div,
  fromExactQty,
  fromInt,
  mul,
  roundHalfUpBigInt,
  ZERO,
} from "../../core/rational";
import { RAT_FACTORS, lengthToM, massToKg, ratePerAreaToKgPerM2, areaToM2, parseUserNumber } from "../../core/units";
import type { MinorUnit } from "../../core/money";
import type { ManualEditData, OpeningGroupData, RoomRecord } from "../../data/db";

export type { WallId };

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

export interface PlasterParams {
  kind: "PL";
  thicknessIn: string;
  layers: number;
  rateLbPerFt2PerIn: string;
  bagLb: string;
  reservePct: string;
  /** Labor rate, minor units per ft². */
  laborRatePerSqftMinor: number | null;
  laborCoef: string;
  primer: PrimerParams;
  beacons: BeaconsParams;
  mesh: MeshParams;
  delivery: DeliveryParams;
  lifting: LiftingParams;
}

export interface TileSurfaceParams {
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
  laborRatePerSqftMinor: number | null;
}

export interface GroutParams {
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

export interface TileExtrasParams {
  holesCount: number;
  holesPriceMinor: number | null;
  cornersCount: number;
  cornersPriceMinor: number | null;
  cutsCount: number;
  cutsPriceMinor: number | null;
}

export interface TileParams {
  kind: "TI";
  floor: TileSurfaceParams;
  walls: TileSurfaceParams;
  grout: GroutParams;
  extras: TileExtrasParams;
}

export type WorkParams = PlasterParams | TileParams;

export const DEFAULT_PLASTER_PARAMS: PlasterParams = {
  kind: "PL",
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

export const DEFAULT_TILE_PARAMS: TileParams = {
  kind: "TI",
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

/** Safe re-typing of the JSON record payload; unknown fields fall back to defaults. */
export function readWorkParams(raw: Record<string, unknown>): WorkParams {
  if (raw["kind"] === "TI") return readTileParams(raw);
  return readPlasterParams(raw);
}

export function readPlasterParams(raw: Record<string, unknown>): PlasterParams {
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

function readSurface(raw: Record<string, unknown>, d: TileSurfaceParams): TileSurfaceParams {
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

export function readTileParams(raw: Record<string, unknown>): TileParams {
  const d = DEFAULT_TILE_PARAMS;
  const floor = raw["floor"] ?? {};
  const walls = raw["walls"] ?? {};
  const grout = raw["grout"] ?? {};
  const extras = raw["extras"] ?? {};
  const f = floor as Record<string, unknown>;
  const w = walls as Record<string, unknown>;
  const g = grout as Record<string, unknown>;
  const e = extras as Record<string, unknown>;
  return {
    kind: "TI",
    floor: readSurface(f, d.floor),
    walls: readSurface(w, d.walls),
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
    extras: {
      holesCount: Math.max(0, Math.trunc(num(e["holesCount"], d.extras.holesCount))),
      holesPriceMinor: optMinor(e["holesPriceMinor"]),
      cornersCount: Math.max(0, Math.trunc(num(e["cornersCount"], d.extras.cornersCount))),
      cornersPriceMinor: optMinor(e["cornersPriceMinor"]),
      cutsCount: Math.max(0, Math.trunc(num(e["cutsCount"], d.extras.cutsCount))),
      cutsPriceMinor: optMinor(e["cutsPriceMinor"]),
    },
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
function rat(raw: string): Rat {
  const parsed = parseUserNumber(raw, 6);
  return parsed.ok ? parsed.value : ZERO;
}

function ratOr(raw: string, fallback: Rat): Rat {
  const parsed = parseUserNumber(raw, 6);
  return parsed.ok ? parsed.value : fallback;
}

/** Minor units per ft² → exact minor units per m² (rate conversion, exact). */
function minorPerSqftToMinorPerM2(minorPerSqft: number): Rat {
  return div(fromInt(minorPerSqft), RAT_FACTORS.ft2ToM2);
}

/** lb/(ft²·in) → exact kg/(m²·mm): 1 in = 25.4 mm. */
function rateLbFt2InToKgM2Mm(rate: Rat): Rat {
  const mmPerIn = mul(lengthToM(fromInt(1n), "in").si, fromInt(1000n));
  return div(mul(rate, RAT_FACTORS.lbToKg), mul(RAT_FACTORS.ft2ToM2, mmPerIn));
}

// ---------------------------------------------------------------------------
// Room → geometry
// ---------------------------------------------------------------------------

function openingGroupToCore(g: OpeningGroupData): {
  id: string;
  kind: "door" | "window";
  count: number;
  widthM?: Rat;
  heightM?: Rat;
  wallId?: WallId | null;
} | null {
  const wallId = g.wallId === "L1" || g.wallId === "L2" || g.wallId === "W1" || g.wallId === "W2" ? g.wallId : null;
  if (g.count <= 0) return null;
  const width = g.widthIn !== null ? rat(g.widthIn) : ZERO;
  const height = g.heightIn !== null ? rat(g.heightIn) : ZERO;
  if (width.n <= 0n || height.n <= 0n) return null;
  return {
    id: g.id,
    kind: g.kind,
    count: g.count,
    widthM: lengthToM(width, "in").si,
    heightM: lengthToM(height, "in").si,
    ...(wallId !== null ? { wallId } : {}),
  };
}

/** The one geometry computation for a room record (GEO-03). */
export function computeRoomSummary(room: RoomRecord): RoomGeometry {
  return computeRoomGeometry({
    lengthM: lengthToM(rat(room.lengthFt), "ft").si,
    widthM: lengthToM(rat(room.widthFt), "ft").si,
    heightM: lengthToM(rat(room.heightFt), "ft").si,
    panoramicWalls: room.panoramicWalls.filter(
      (w): w is WallId => w === "L1" || w === "L2" || w === "W1" || w === "W2",
    ),
    openingGroups: room.openingGroups.flatMap((g) => {
      const core = openingGroupToCore(g);
      return core ? [core] : [];
    }),
  });
}

/** m² → exact ft² for display. */
export function areaToFt2(areaM2: Rat): Rat {
  return div(areaM2, RAT_FACTORS.ft2ToM2);
}

/** Half-up display of an area in ft², 2 decimals. */
export function areaFt2Display(areaM2: Rat): string {
  return areaDisplay2(areaToFt2(areaM2));
}

// ---------------------------------------------------------------------------
// Work → core inputs → estimate
// ---------------------------------------------------------------------------

export type PriceMap = ReadonlyMap<string, number>;

/** Catalog price or null (N-04: unknown price keeps the quantity, null amount). */
function priceOf(prices: PriceMap, id: string): Rat | null {
  const minor = prices.get(id);
  return typeof minor === "number" && Number.isInteger(minor) && minor >= 0 ? fromInt(minor) : null;
}

function surfaceCore(
  p: TileSurfaceParams,
  areaM2: Rat,
  prices: PriceMap,
  boxPriceId: string,
): TileSurfaceInput {
  const sideIn = rat(p.sideIn);
  const sideMm = sideIn.n > 0n ? mul(lengthToM(sideIn, "in").si, fromInt(1000n)) : null;
  return {
    enabled: p.enabled,
    areaM2,
    boxAreaM2: areaToM2(rat(p.boxAreaFt2), "ft2").si,
    boxPriceMinor: priceOf(prices, boxPriceId),
    tileAmm: sideMm,
    tileBmm: sideMm,
    wastePct: rat(p.wastePct),
    glueEnabled: p.glueEnabled,
    glueKgPerM2: ratePerAreaToKgPerM2(rat(p.glueRateLbPerFt2), "lb", "ft2").si,
    glueLayers: p.glueLayers,
    glueBagKg: massToKg(rat(p.glueBagLb), "lb").si,
    glueBagPriceMinor: priceOf(prices, "glue-bag"),
    laborRatePerM2Minor:
      p.laborRatePerSqftMinor !== null ? minorPerSqftToMinorPerM2(p.laborRatePerSqftMinor) : null,
  };
}

function buildPlasterInput(room: RoomRecord, params: PlasterParams, prices: PriceMap): PlasterInput {
  const geometry = computeRoomSummary(room);
  const rate = rat(params.rateLbPerFt2PerIn);
  return {
    areaM2: geometry.wallNetM2,
    layerMm: mul(lengthToM(rat(params.thicknessIn), "in").si, fromInt(1000n)),
    layerCount: params.layers,
    qKgPerM2PerMm: rateLbFt2InToKgM2Mm(rate),
    bagKg: massToKg(rat(params.bagLb), "lb").si,
    bagPriceMinor: priceOf(prices, "plaster-mix-bag"),
    reservePct: rat(params.reservePct),
    laborRatePerM2Minor:
      params.laborRatePerSqftMinor !== null ? minorPerSqftToMinorPerM2(params.laborRatePerSqftMinor) : null,
    laborCoef: ratOr(params.laborCoef, fromInt(1n)),
    ...(params.primer.enabled
      ? {
          primer: {
            enabled: true,
            // gal/100 ft² → L/m² exactly.
            rateLPerM2: div(
              mul(rat(params.primer.rateGalPer100Ft2), RAT_FACTORS.usGalToL),
              mul(fromInt(100n), RAT_FACTORS.ft2ToM2),
            ),
            layers: params.primer.layers,
            packL: rat(params.primer.packL),
            packPriceMinor: priceOf(prices, "primer-pack"),
          },
        }
      : {}),
    ...(params.beacons.enabled
      ? {
          beacons: {
            enabled: true,
            stepM: lengthToM(rat(params.beacons.stepIn), "in").si,
            beaconLengthM: lengthToM(rat(params.beacons.lengthFt), "ft").si,
            reservePct: rat(params.beacons.reservePct),
            pricePerPieceMinor: priceOf(prices, "beacons"),
            walls: geometry.walls.map((w) => ({
              wallId: w.wallId,
              widthM: w.lengthM,
              rawWallM2: w.rawWallM2,
              panoramic: w.panoramic,
            })),
            heightM: lengthToM(rat(room.heightFt), "ft").si,
            ...(params.beacons.manualCount !== null ? { manualCount: params.beacons.manualCount } : {}),
          },
        }
      : {}),
    ...(params.mesh.enabled
      ? {
          mesh: {
            enabled: true,
            reservePct: rat(params.mesh.reservePct),
            soldByRoll: true,
            rollM2: areaToM2(rat(params.mesh.rollAreaFt2), "ft2").si,
            priceMinor: priceOf(prices, "mesh-roll"),
          },
        }
      : {}),
    ...(params.delivery.enabled
      ? {
          delivery: {
            enabled: true,
            amountMinor: params.delivery.amountMinor !== null ? fromInt(params.delivery.amountMinor) : null,
          },
        }
      : {}),
    ...(params.lifting.enabled
      ? {
          lifting: {
            enabled: true,
            mode: params.lifting.mode,
            amountMinor: params.lifting.amountMinor !== null ? fromInt(params.lifting.amountMinor) : null,
            pricePerBagMinor:
              params.lifting.pricePerBagMinor !== null ? fromInt(params.lifting.pricePerBagMinor) : null,
          },
        }
      : {}),
  };
}

function buildTileInput(room: RoomRecord, params: TileParams, prices: PriceMap): TileInput {
  const geometry = computeRoomSummary(room);
  const groutJointMm = (raw: string): Rat | null => {
    const inches = rat(raw);
    return inches.n > 0n ? mul(lengthToM(inches, "in").si, fromInt(1000n)) : null;
  };
  return {
    floor: surfaceCore(params.floor, geometry.floorM2, prices, "tile-floor-box"),
    walls: surfaceCore(params.walls, geometry.wallNetM2, prices, "tile-wall-box"),
    grout: {
      enabled: params.grout.enabled,
      mode: params.grout.mode,
      groutWidthMm: groutJointMm(params.grout.jointWidthIn),
      groutDepthMm: groutJointMm(params.grout.jointDepthIn),
      yieldKgPerL: ratOr(params.grout.yieldKgPerL, ZERO),
      rateKgPerM2: rat(params.grout.rateKgPerM2),
      packKg: massToKg(rat(params.grout.packLb), "lb").si,
      packPriceMinor: priceOf(prices, "grout-pack"),
      reservePct: rat(params.grout.reservePct),
    },
    extras: {
      holes: { count: params.extras.holesCount, rateMinor: optRat(params.extras.holesPriceMinor) },
      corners: { count: params.extras.cornersCount, rateMinor: optRat(params.extras.cornersPriceMinor) },
      cuts: { count: params.extras.cutsCount, rateMinor: optRat(params.extras.cutsPriceMinor) },
    },
  };
}

function optRat(minor: number | null): Rat | null {
  return minor !== null && minor >= 0 ? fromInt(minor) : null;
}

/** Full effective estimate for a work: geometry + base lines + manual edits (F-11). */
export interface WorkEstimate {
  readonly geometry: RoomGeometry;
  readonly base: CalcResult;
  readonly effective: readonly EffectiveLine[];
  readonly summary: EstimateSummary;
}

export function computeWorkEstimate(
  room: RoomRecord,
  params: WorkParams,
  manualEdits: readonly ManualEditData[],
  prices: PriceMap,
  adjustments: AdjustmentsParams,
): WorkEstimate {
  const geometry = computeRoomSummary(room);
  const base: CalcResult =
    params.kind === "PL"
      ? calculatePlaster(buildPlasterInput(room, params, prices))
      : calculateTile(buildTileInput(room, params, prices));
  const effective = applyManualEdits(base.lines, manualEdits);
  const summary = summarizeEstimate(effective, {
    uplift: { mode: adjustments.upliftMode, percent: rat(adjustments.upliftPct) },
    // FIXED discount values are stored as decimal minor units.
    discount: { mode: adjustments.discountMode, value: rat(adjustments.discountValue) },
  });
  return { geometry, base, effective, summary };
}

// ---------------------------------------------------------------------------
// Manual edits (F-11)
// ---------------------------------------------------------------------------

export type LineSource = "auto" | "edited" | "manual";

/** A core line after manual edits; source drives the UI provenance badge. */
export interface EffectiveLine extends EstimateLine {
  readonly source: LineSource;
}

/** Applies F-11 edits: suppress hides, fix overrides qty/price/unit, manual appends. */
export function applyManualEdits(
  lines: readonly EstimateLine[],
  edits: readonly ManualEditData[],
): readonly EffectiveLine[] {
  const suppressed = new Set<string>();
  const fixes = new Map<string, ManualEditData & { kind: "fix" }>();
  const manuals: ManualEditData[] = [];
  for (const edit of edits) {
    if (edit.kind === "suppress") suppressed.add(edit.slotKey);
    else if (edit.kind === "fix") fixes.set(edit.slotKey, edit);
    else manuals.push(edit);
  }

  const effective: EffectiveLine[] = [];
  for (const line of lines) {
    if (suppressed.has(line.slotKey)) continue;
    const fix = fixes.get(line.slotKey);
    if (!fix) {
      effective.push({ ...line, source: "auto" });
      continue;
    }
    effective.push({ ...applyFix(line, fix), source: "edited" });
  }

  for (const edit of manuals) {
    if (edit.kind !== "manual") continue;
    if (suppressed.has(edit.slotKey)) continue;
    const unitPrice: Rat | null = edit.unitPriceMinor !== null ? fromInt(edit.unitPriceMinor) : null;
    const qty: Rat | null = edit.qty !== null ? rat(edit.qty) : null;
    const amount: MinorUnit | null =
      unitPrice !== null && qty !== null ? roundHalfUpBigInt(mul(qty, unitPrice)) : null;
    effective.push({
      slotKey: edit.slotKey,
      groupId: edit.groupId,
      labelKey: edit.label,
      qtyExact: qty,
      unit: edit.unit,
      packs: null,
      unitPriceExact: unitPrice !== null ? { num: unitPrice.n.toString(), den: unitPrice.d.toString() } : null,
      amountMinor: amount,
      status: amount === null ? "incomplete" : amount === 0n ? "zero" : "complete",
      trace: [{ op: "manual", detail: "manual line: qty × price" }],
      source: "manual",
    });
  }
  return effective;
}

/**
 * A fixed line (F-11): the edited billed quantity replaces the quantity
 * basis; otherwise the pack count (or the exact quantity) is billed at the
 * effective unit price. The amount is rounded once, half-up (§6).
 */
function applyFix(line: EstimateLine, fix: ManualEditData & { kind: "fix" }): EstimateLine {
  const unitPrice: Rat | null =
    fix.unitPriceMinor !== null
      ? fromInt(fix.unitPriceMinor)
      : line.unitPriceExact !== null
        ? fromExactQty(line.unitPriceExact)
        : null;

  const editedQty: Rat | null = fix.qty !== null ? rat(fix.qty) : null;
  const billedQty: Rat | null = editedQty ?? (line.packs !== null ? fromInt(line.packs) : line.qtyExact);

  const amount: MinorUnit | null =
    unitPrice !== null && billedQty !== null ? roundHalfUpBigInt(mul(billedQty, unitPrice)) : null;

  return {
    ...line,
    qtyExact: editedQty ?? line.qtyExact,
    unit: fix.unit ?? line.unit,
    unitPriceExact: unitPrice !== null ? { num: unitPrice.n.toString(), den: unitPrice.d.toString() } : null,
    amountMinor: amount,
    status: amount === null ? "incomplete" : amount === 0n ? "zero" : "complete",
    trace: [
      ...line.trace,
      {
        op: "manualFix",
        detail: `manual fix: billed ${billedQty !== null ? `${billedQty.n}/${billedQty.d}` : "?"} × price → ${amount ?? "?"} minor`,
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Project-level totals
// ---------------------------------------------------------------------------

/** The document net of a work; falls back to the known part when lines lack prices (N-04). */
export function workTotalMinor(summary: EstimateSummary): MinorUnit {
  return summary.docNetMinor ?? summary.knownPartMinor;
}

/** Recomputes one work's estimate from records — the reload path (F-12). */
export function estimateFromRecords(
  room: RoomRecord,
  workParamsRaw: Record<string, unknown>,
  manualEdits: readonly ManualEditData[],
  prices: PriceMap,
): WorkEstimate {
  return computeWorkEstimate(room, readWorkParams(workParamsRaw), manualEdits, prices, readAdjustments(workParamsRaw));
}

/** Sum of docNet (or known part) across works; used by list and project screens. */
export function projectTotalMinor(works: readonly { summary: EstimateSummary }[]): MinorUnit {
  return works.reduce((acc, w) => acc + workTotalMinor(w.summary), 0n);
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** ExactQty unit price → half-up minor units (line display and PDF share it). */
export function minorFromExactQty(q: ExactQty): MinorUnit {
  return roundHalfUpBigInt(fromExactQty(q));
}

/** Integer minor units → "$1,234.56" (USD, 2 minor digits). */
export function formatMinor(value: MinorUnit | null): string {
  if (value === null) return "—";
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const dollars = abs / 100n;
  const cents = (abs % 100n).toString().padStart(2, "0");
  const grouped = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}$${grouped}.${cents}`;
}

/** Parses a user dollar amount ("12.5", "$12.50") into integer minor units. */
export function parseMoneyMinor(raw: string): number | null {
  const cleaned = raw.replace(/^\$/, "").trim();
  const parsed = parseUserNumber(cleaned, 2);
  if (!parsed.ok) return null;
  const cents = roundHalfUpBigInt(mul(parsed.value, fromInt(100n)));
  return cents >= 0n && cents <= Number.MAX_SAFE_INTEGER ? Number(cents) : null;
}

/** Quantity display for a line: exact quantity (2 decimals) with unit. */
export function qtyDisplay(line: EstimateLine): string {
  const number = qtyDisplayNoUnit(line);
  return line.unit ? `${number} ${line.unit}` : number;
}

/** Quantity without the unit suffix (PDF column layout uses its own unit column). */
export function qtyDisplayNoUnit(line: EstimateLine): string {
  if (line.qtyExact === null) return "—";
  const scaled = mul(line.qtyExact, fromInt(100n));
  const halfUp = roundHalfUpBigInt(scaled);
  const whole = halfUp / 100n;
  const frac = (halfUp % 100n).toString().padStart(2, "0");
  return `${whole}.${frac}`;
}
