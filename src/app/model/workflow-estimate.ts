/**
 * Estimate domain ("смета"): room record → core geometry, stored params +
 * price map → core inputs, and the full effective estimate for a work.
 * The single source of numbers for every screen (TZ §12).
 */

import {
  type CalcResult,
  type EstimateSummary,
  type PlasterInput,
  areaDisplay2,
  calculatePlaster,
  summarizeEstimate,
} from "../../core/calc";
import { calculateTile, type TileInput, type TileSurfaceInput } from "../../core/tile";
import {
  calculatePaint,
  paintAreaM2,
  type PaintCoatInput,
  type PaintInput,
  type PuttyInput,
} from "../../core/paint";
import { computeRoomGeometry, type OpeningGroupInput, type RoomGeometry, type WallId } from "../../core/geometry";
import { type Rat, div, fromInt, mul, ZERO } from "../../core/rational";
import { RAT_FACTORS, lengthToM, liquidToL, massToKg, ratePerAreaToKgPerM2, areaToM2 } from "../../core/units";
import { TAX_NONE, type TaxSpec } from "../../core/tax";
import type { ManualEditData, OpeningGroupData, RoomRecord } from "../../data/db";
import type { UnitSystem } from "../../data/regions";
import { applyManualEdits, type EffectiveLine } from "./workflow-edits";
import {
  minorPerSqftToMinorPerM2,
  rateLbFt2InToKgM2Mm,
  rat,
  ratOr,
  type AdjustmentsParams,
  type ImperialPlasterParams,
  type ImperialTileParams,
  type ImperialTileSurfaceParams,
  type MetricPlasterParams,
  type MetricTileParams,
  type MetricTileSurfaceParams,
  type ImperialPaintParams,
  type MetricPaintParams,
  type PaintParams,
  type PlasterParams,
  type TileParams,
  type WorkParams,
} from "./workflow-params";

function openingGroupToCore(g: OpeningGroupData, unitSystem: UnitSystem): OpeningGroupInput | null {
  const wallId = g.wallId === "L1" || g.wallId === "L2" || g.wallId === "W1" || g.wallId === "W2" ? g.wallId : null;
  if (g.count <= 0) return null;
  const widthRaw = unitSystem === "metric" ? g.widthM : g.widthIn;
  const heightRaw = unitSystem === "metric" ? g.heightM : g.heightIn;
  const width = widthRaw !== null && widthRaw !== undefined ? rat(widthRaw) : ZERO;
  const height = heightRaw !== null && heightRaw !== undefined ? rat(heightRaw) : ZERO;
  if (width.n <= 0n || height.n <= 0n) return null;
  const widthM = unitSystem === "metric" ? width : lengthToM(width, "in").si;
  const heightM = unitSystem === "metric" ? height : lengthToM(height, "in").si;
  return {
    id: g.id,
    kind: g.kind,
    count: g.count,
    widthM,
    heightM,
    // GEO-02: the persisted confirmation clears the preliminary flag in the core.
    confirmedOutsidePanorama: g.confirmedOutsidePanorama === true,
    ...(wallId !== null ? { wallId } : {}),
  };
}

/** The one geometry computation for a room record (GEO-03). */
export function computeRoomSummary(room: RoomRecord, unitSystem: UnitSystem = "imperial"): RoomGeometry {
  const metric = unitSystem === "metric";
  const dim = (ft: string, m: string | null | undefined): Rat => (metric ? rat(m ?? "0") : rat(ft));
  return computeRoomGeometry({
    lengthM: metric ? dim("", room.lengthM) : lengthToM(rat(room.lengthFt), "ft").si,
    widthM: metric ? dim("", room.widthM) : lengthToM(rat(room.widthFt), "ft").si,
    heightM: metric ? dim("", room.heightM) : lengthToM(rat(room.heightFt), "ft").si,
    panoramicWalls: room.panoramicWalls.filter(
      (w): w is WallId => w === "L1" || w === "L2" || w === "W1" || w === "W2",
    ),
    openingGroups: room.openingGroups.flatMap((g) => {
      const core = openingGroupToCore(g, unitSystem);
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

/** Half-up display of an area in m², 2 decimals (metric projects). */
export function areaM2Display(areaM2: Rat): string {
  return areaDisplay2(areaM2);
}

/** Area in the display unit of the unit system, 2 decimals. */
export function areaDisplay(areaM2: Rat, unitSystem: UnitSystem): string {
  return unitSystem === "metric" ? areaM2Display(areaM2) : areaFt2Display(areaM2);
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

function imperialSurfaceCore(
  p: ImperialTileSurfaceParams,
  areaM2: Rat,
  prices: PriceMap,
  boxPriceId: string,
): TileSurfaceInput {
  const sideIn = rat(p.sideIn);
  const sideMm = sideIn.n > 0n ? mul(lengthToM(sideIn, "in").si, fromInt(1000n)) : null;
  return {
    enabled: p.enabled,
    // A disabled surface carries no work: zero area → zero lines (TZ §5.2).
    areaM2: p.enabled ? areaM2 : ZERO,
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

/** Metric surface: values are already SI; no conversion, exactness trivially holds. */
function metricSurfaceCore(
  p: MetricTileSurfaceParams,
  areaM2: Rat,
  prices: PriceMap,
  boxPriceId: string,
): TileSurfaceInput {
  const sideMm = rat(p.sideMm);
  return {
    enabled: p.enabled,
    // A disabled surface carries no work: zero area → zero lines (TZ §5.2).
    areaM2: p.enabled ? areaM2 : ZERO,
    boxAreaM2: rat(p.boxAreaM2),
    boxPriceMinor: priceOf(prices, boxPriceId),
    tileAmm: sideMm.n > 0n ? sideMm : null,
    tileBmm: sideMm.n > 0n ? sideMm : null,
    wastePct: rat(p.wastePct),
    glueEnabled: p.glueEnabled,
    glueKgPerM2: rat(p.glueRateKgPerM2),
    glueLayers: p.glueLayers,
    glueBagKg: rat(p.glueBagKg),
    glueBagPriceMinor: priceOf(prices, "glue-bag"),
    laborRatePerM2Minor: p.laborRatePerM2Minor !== null ? fromInt(p.laborRatePerM2Minor) : null,
  };
}

function buildPlasterInput(room: RoomRecord, params: PlasterParams, prices: PriceMap): PlasterInput {
  return params.unitSystem === "metric"
    ? buildMetricPlasterInput(room, params, prices)
    : buildImperialPlasterInput(room, params, prices);
}

function buildImperialPlasterInput(
  room: RoomRecord,
  params: ImperialPlasterParams,
  prices: PriceMap,
): PlasterInput {
  const geometry = computeRoomSummary(room, "imperial");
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
  return params.unitSystem === "metric"
    ? buildMetricTileInput(room, params, prices)
    : buildImperialTileInput(room, params, prices);
}

function buildImperialTileInput(room: RoomRecord, params: ImperialTileParams, prices: PriceMap): TileInput {
  const geometry = computeRoomSummary(room, "imperial");
  const groutJointMm = (raw: string): Rat | null => {
    const inches = rat(raw);
    return inches.n > 0n ? mul(lengthToM(inches, "in").si, fromInt(1000n)) : null;
  };
  return {
    floor: imperialSurfaceCore(params.floor, geometry.floorM2, prices, "tile-floor-box"),
    walls: imperialSurfaceCore(params.walls, geometry.wallNetM2, prices, "tile-wall-box"),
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

function buildMetricTileInput(room: RoomRecord, params: MetricTileParams, prices: PriceMap): TileInput {
  const geometry = computeRoomSummary(room, "metric");
  const groutJointMm = (raw: string): Rat | null => {
    const mm = rat(raw);
    return mm.n > 0n ? mm : null;
  };
  return {
    floor: metricSurfaceCore(params.floor, geometry.floorM2, prices, "tile-floor-box"),
    walls: metricSurfaceCore(params.walls, geometry.wallNetM2, prices, "tile-wall-box"),
    grout: {
      enabled: params.grout.enabled,
      mode: params.grout.mode,
      groutWidthMm: groutJointMm(params.grout.jointWidthMm),
      groutDepthMm: groutJointMm(params.grout.jointDepthMm),
      yieldKgPerL: ratOr(params.grout.yieldKgPerL, ZERO),
      rateKgPerM2: rat(params.grout.rateKgPerM2),
      packKg: rat(params.grout.packKg),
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

// ---------------------------------------------------------------------------
// Paint (PA, TZ §5.4) + optional putty stage (SH §5.7)
// ---------------------------------------------------------------------------

/** Paintable area: GEO-03 walls net + ceiling of the enabled surfaces —
 * the opening deductions are never recomputed here (GEO-03). */
function paintSurfaceArea(room: RoomRecord, params: PaintParams, unitSystem: UnitSystem): Rat {
  const geometry = computeRoomSummary(room, unitSystem);
  return paintAreaM2(
    params.wallsEnabled ? geometry.wallNetM2 : null,
    params.ceilingEnabled ? geometry.ceilingM2 : null,
  );
}

function buildImperialPaintInput(room: RoomRecord, params: ImperialPaintParams, prices: PriceMap): PaintInput {
  const area = paintSurfaceArea(room, params, "imperial");
  const galPer100Ft2ToLPerM2 = (rate: Rat): Rat => div(mul(rate, RAT_FACTORS.usGalToL), mul(fromInt(100n), RAT_FACTORS.ft2ToM2));
  const ft2PerGalToM2PerL = (coverage: Rat): Rat => div(mul(coverage, RAT_FACTORS.ft2ToM2), RAT_FACTORS.usGalToL);
  const packGalToL = (raw: string): Rat => liquidToL(rat(raw), "usGal").si;
  const laborRate = (minor: number | null): Rat | null =>
    minor !== null ? minorPerSqftToMinorPerM2(minor) : null;

  const paint: PaintCoatInput = {
    enabled: true,
    areaM2: area,
    coats: params.paintCoats,
    rateMode: params.paintRateMode,
    coverageM2PerL:
      params.paintRateMode === "COVERAGE" ? ft2PerGalToM2PerL(rat(params.paintCoverageFt2PerGal)) : null,
    lPerM2: params.paintRateMode === "CONSUMPTION" ? galPer100Ft2ToLPerM2(rat(params.paintGalPer100Ft2)) : null,
    packL: packGalToL(params.paintPackGal),
    packPriceMinor: priceOf(prices, "paint-pack"),
    reservePct: rat(params.paintReservePct),
    laborRatePerM2Minor: laborRate(params.paintLaborRatePerSqftMinor),
  };
  const primer: PaintCoatInput = {
    enabled: params.primerEnabled,
    areaM2: area,
    coats: params.primerLayers,
    rateMode: "CONSUMPTION",
    coverageM2PerL: null,
    lPerM2: galPer100Ft2ToLPerM2(rat(params.primerGalPer100Ft2)),
    packL: packGalToL(params.primerPackGal),
    packPriceMinor: priceOf(prices, "primer-pack"),
    reservePct: rat(params.primerReservePct),
    laborRatePerM2Minor: laborRate(params.primerLaborRatePerSqftMinor),
  };
  const putty: PuttyInput = {
    enabled: params.puttyEnabled,
    areaM2: area,
    layers: params.puttyLayers,
    rateKgPerM2: ratePerAreaToKgPerM2(rat(params.puttyRateLbPerFt2), "lb", "ft2").si,
    bagKg: massToKg(rat(params.puttyBagLb), "lb").si,
    bagPriceMinor: priceOf(prices, "putty-bag"),
    reservePct: rat(params.puttyReservePct),
    laborRatePerM2Minor: laborRate(params.puttyLaborRatePerSqftMinor),
  };
  return { primer, paint, putty };
}

function buildMetricPaintInput(room: RoomRecord, params: MetricPaintParams, prices: PriceMap): PaintInput {
  const area = paintSurfaceArea(room, params, "metric");
  const laborRate = (minor: number | null): Rat | null => (minor !== null ? fromInt(minor) : null);

  const paint: PaintCoatInput = {
    enabled: true,
    areaM2: area,
    coats: params.paintCoats,
    rateMode: params.paintRateMode,
    coverageM2PerL: params.paintRateMode === "COVERAGE" ? rat(params.paintCoverageM2PerL) : null,
    lPerM2: params.paintRateMode === "CONSUMPTION" ? rat(params.paintLPerM2) : null,
    packL: rat(params.paintPackL),
    packPriceMinor: priceOf(prices, "paint-pack"),
    reservePct: rat(params.paintReservePct),
    laborRatePerM2Minor: laborRate(params.paintLaborRatePerM2Minor),
  };
  const primer: PaintCoatInput = {
    enabled: params.primerEnabled,
    areaM2: area,
    coats: params.primerLayers,
    rateMode: "CONSUMPTION",
    coverageM2PerL: null,
    lPerM2: rat(params.primerLPerM2),
    packL: rat(params.primerPackL),
    packPriceMinor: priceOf(prices, "primer-pack"),
    reservePct: rat(params.primerReservePct),
    laborRatePerM2Minor: laborRate(params.primerLaborRatePerM2Minor),
  };
  const putty: PuttyInput = {
    enabled: params.puttyEnabled,
    areaM2: area,
    layers: params.puttyLayers,
    rateKgPerM2: rat(params.puttyRateKgPerM2),
    bagKg: rat(params.puttyBagKg),
    bagPriceMinor: priceOf(prices, "putty-bag"),
    reservePct: rat(params.puttyReservePct),
    laborRatePerM2Minor: laborRate(params.puttyLaborRatePerM2Minor),
  };
  return { primer, paint, putty };
}

function buildPaintInput(room: RoomRecord, params: PaintParams, prices: PriceMap): PaintInput {
  return params.unitSystem === "metric"
    ? buildMetricPaintInput(room, params, prices)
    : buildImperialPaintInput(room, params, prices);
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
  tax: TaxSpec = TAX_NONE,
): WorkEstimate {
  const geometry = computeRoomSummary(room, params.unitSystem);
  const base: CalcResult =
    params.kind === "PL"
      ? calculatePlaster(buildPlasterInput(room, params, prices))
      : params.kind === "TI"
        ? calculateTile(buildTileInput(room, params, prices))
        : calculatePaint(buildPaintInput(room, params, prices));
  const effective = applyManualEdits(base.lines, manualEdits);
  const summary = summarizeEstimate(effective, {
    uplift: { mode: adjustments.upliftMode, percent: rat(adjustments.upliftPct) },
    // FIXED discount values are stored as decimal minor units.
    discount: { mode: adjustments.discountMode, value: rat(adjustments.discountValue) },
    tax,
  });
  return { geometry, base, effective, summary };
}

/** Metric plaster: every value is already SI; prices come from the UA/RU/PL catalog. */
function buildMetricPlasterInput(
  room: RoomRecord,
  params: MetricPlasterParams,
  prices: PriceMap,
): PlasterInput {
  const geometry = computeRoomSummary(room, "metric");
  return {
    areaM2: geometry.wallNetM2,
    layerMm: rat(params.thicknessMm),
    layerCount: params.layers,
    qKgPerM2PerMm: ratOr(params.rateKgPerM2PerMm, ZERO),
    bagKg: rat(params.bagKg),
    bagPriceMinor: priceOf(prices, "plaster-mix-bag"),
    reservePct: rat(params.reservePct),
    laborRatePerM2Minor: params.laborRatePerM2Minor !== null ? fromInt(params.laborRatePerM2Minor) : null,
    laborCoef: ratOr(params.laborCoef, fromInt(1n)),
    ...(params.primer.enabled
      ? {
          primer: {
            enabled: true,
            rateLPerM2: rat(params.primer.rateLPerM2),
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
            stepM: rat(params.beacons.stepM),
            beaconLengthM: rat(params.beacons.lengthM),
            reservePct: rat(params.beacons.reservePct),
            pricePerPieceMinor: priceOf(prices, "beacons"),
            walls: geometry.walls.map((w) => ({
              wallId: w.wallId,
              widthM: w.lengthM,
              rawWallM2: w.rawWallM2,
              panoramic: w.panoramic,
            })),
            heightM: rat(room.heightM ?? "0"),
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
            rollM2: rat(params.mesh.rollAreaM2),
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

// ---------------------------------------------------------------------------
// Manual edits (F-11)
// ---------------------------------------------------------------------------
