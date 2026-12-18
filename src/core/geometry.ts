/**
 * Room geometry per TZ §4 (GEO-01…GEO-03).
 *
 * THE single geometry function of the app: calculators consume its output
 * and never repeat the deductions (TZ GEO-03). All values are exact
 * rationals; money never enters here.
 *
 * Model:
 * - Rectangular room: walls L1, L2 of length L; walls W1, W2 of width W;
 *   common height H. P = 2×(L+W), wallGross = P×H, floor = ceiling = L×W.
 * - Panorama is a per-real-wall switch: panorama = Σ(wallWidth × H).
 * - Quick entry groups by kind door|window: count × width × height,
 *   optionally attached to a wall. US demo sizes: doors 36×80 in,
 *   windows 48×36 in (GEO-02).
 * - Per non-panoramic wall: rawWall = wallWidth×H − Σ(assigned openings).
 *   rawNet = Σ(rawWall) − Σ(unassigned openings). wallNet = max(0, rawNet).
 * - An opening attached to a panoramic wall deducts zero for normal
 *   deductions (the door/leaf is already accounted for by the panorama)
 *   and is reported in the explanation (GEO-02).
 */

import {
  type Rat,
  add,
  cmp,
  fromInt,
  isNegative,
  mul,
  sub,
  ZERO,
} from "./rational";
import { LIMITS, checkRange } from "./units";

export type WallId = "L1" | "L2" | "W1" | "W2";
export const WALL_IDS: readonly WallId[] = ["L1", "L2", "W1", "W2"];

export type OpeningKind = "door" | "window";

export interface OpeningGroupInput {
  readonly id: string;
  readonly kind: OpeningKind;
  /** Discrete count, 0..100000 (N-03). A zero-count group needs no sizes. */
  readonly count: number;
  readonly widthM?: Rat;
  readonly heightM?: Rat;
  /** Optional wall attachment; null/absent = unassigned. */
  readonly wallId?: WallId | null;
  /** User confirmation that an unassigned group sits outside any panorama (GEO-02). */
  readonly confirmedOutsidePanorama?: boolean;
}

export interface RoomGeometryInput {
  readonly lengthM: Rat;
  readonly widthM: Rat;
  readonly heightM: Rat;
  /** Panorama switch per real wall; absent = false. */
  readonly panoramicWalls?: readonly WallId[];
  readonly openingGroups?: readonly OpeningGroupInput[];
}

export type GeometryWarningCode =
  | "OPENINGS_EXCEED_AREA"
  | "OPENING_EXCEEDS_WALL"
  | "NO_WALL_SURFACE"
  | "PANORAMIC_OPENING_IGNORED"
  | "UNASSIGNED_OPENINGS_WITH_PANORAMA"
  | "ALL_WALLS_PANORAMIC_UNASSIGNED_OPENINGS"
  | "DIMENSION_OUT_OF_RANGE"
  | "COUNT_OUT_OF_RANGE";

export interface GeometryWarning {
  readonly code: GeometryWarningCode;
  /** Wall, group or room the warning refers to. */
  readonly subject: string;
  readonly message: string;
}

export interface WallResult {
  readonly wallId: WallId;
  readonly lengthM: Rat;
  readonly panoramic: boolean;
  /** wallWidth×H − Σ(assigned openings) for a non-panoramic wall; 0 for panoramic. */
  readonly rawWallM2: Rat;
  readonly assignedOpeningM2: Rat;
}

export interface RoomGeometry {
  readonly perimeterM: Rat;
  readonly wallGrossM2: Rat;
  readonly floorM2: Rat;
  readonly ceilingM2: Rat;
  readonly panoramaM2: Rat;
  /** Σ rawWall − Σ unassigned openings, before the max(0, ·) guard. */
  readonly rawNetM2: Rat;
  /** max(0, rawNet) — the only wall figure calculators may consume. */
  readonly wallNetM2: Rat;
  readonly openingsDeductedM2: Rat;
  readonly walls: readonly WallResult[];
  readonly warnings: readonly GeometryWarning[];
  /** True when unassigned openings with a panorama present make the result preliminary (GEO-02). */
  readonly preliminary: boolean;
}

/**
 * The one room-geometry computation. Throws on nothing: hard input errors
 * (N-03 ranges) come back as warnings with DIMENSION_OUT_OF_RANGE /
 * COUNT_OUT_OF_RANGE and a zeroed, clearly preliminary result.
 */
export function computeRoomGeometry(input: RoomGeometryInput): RoomGeometry {
  const warnings: GeometryWarning[] = [];

  for (const [label, value] of [
    ["length", input.lengthM],
    ["width", input.widthM],
    ["height", input.heightM],
  ] as const) {
    const range = checkRange(value, LIMITS.ROOM_DIM_M_MAX, false, label);
    if (!range.ok) {
      warnings.push({ code: "DIMENSION_OUT_OF_RANGE", subject: "room", message: range.message });
    }
  }

  const L = input.lengthM;
  const W = input.widthM;
  const H = input.heightM;
  const panoramic = new Set<WallId>(input.panoramicWalls ?? []);

  const perimeter = add(mul(fromInt(2n), L), mul(fromInt(2n), W));
  const wallGross = mul(perimeter, H);
  const floor = mul(L, W);
  const ceiling = floor;

  const panorama = WALL_IDS.filter((id) => panoramic.has(id)).reduce(
    (acc, id) => add(acc, mul(wallLength(id, L, W), H)),
    ZERO,
  );

  const groups = input.openingGroups ?? [];
  for (const g of groups) {
    if (!Number.isInteger(g.count) || g.count < 0 || g.count > LIMITS.DISCRETE_MAX) {
      warnings.push({
        code: "COUNT_OUT_OF_RANGE",
        subject: g.id,
        message: `opening group ${g.id}: count must be an integer 0..${LIMITS.DISCRETE_MAX}`,
      });
    }
    if (g.count > 0) {
      for (const [label, value] of [
        ["width", g.widthM],
        ["height", g.heightM],
      ] as const) {
        if (!value) {
          warnings.push({
            code: "COUNT_OUT_OF_RANGE",
            subject: g.id,
            message: `opening group ${g.id}: ${label} is required for a non-empty group`,
          });
          continue;
        }
        const range = checkRange(value, LIMITS.ROOM_DIM_M_MAX, false, label);
        if (!range.ok) {
          warnings.push({ code: "DIMENSION_OUT_OF_RANGE", subject: g.id, message: range.message });
        }
      }
    }
  }

  // Opening areas. A group attached to a panoramic wall deducts zero.
  const assignedPerWall = new Map<WallId, Rat>(WALL_IDS.map((id) => [id, ZERO]));
  let unassignedDeduction: Rat = ZERO;
  let deductedTotal: Rat = ZERO;

  for (const g of groups) {
    // An invalid count is already flagged above; it contributes nothing to
    // arithmetic instead of crashing the whole computation (N-03).
    const countValid = Number.isInteger(g.count) && g.count >= 0 && g.count <= LIMITS.DISCRETE_MAX;
    if (!countValid || g.count === 0 || !g.widthM || !g.heightM) continue;
    const groupArea = mul(mul(g.widthM, g.heightM), fromInt(BigInt(g.count)));

    if (g.wallId && panoramic.has(g.wallId)) {
      // Already inside the panorama — no second deduction (GEO-02).
      warnings.push({
        code: "PANORAMIC_OPENING_IGNORED",
        subject: g.id,
        message: `opening group ${g.id} sits on panoramic wall ${g.wallId}; it deducts nothing beyond the panorama`,
      });
      continue;
    }

    if (g.wallId) {
      assignedPerWall.set(g.wallId, add(assignedPerWall.get(g.wallId) ?? ZERO, groupArea));
      // Opening larger than the wall itself is flagged per wall (GEO-03).
      const wallLen = wallLength(g.wallId, L, W);
      if (cmp(g.widthM, wallLen) > 0 || cmp(g.heightM, H) > 0) {
        warnings.push({
          code: "OPENING_EXCEEDS_WALL",
          subject: g.wallId,
          message: `opening group ${g.id} exceeds the bounds of wall ${g.wallId}`,
        });
      }
    } else {
      unassignedDeduction = add(unassignedDeduction, groupArea);
    }
    deductedTotal = add(deductedTotal, groupArea);
  }

  // Per-wall raw areas, non-panoramic walls only (GEO-03).
  const walls: WallResult[] = WALL_IDS.map((id) => {
    const wallLen = wallLength(id, L, W);
    const isPano = panoramic.has(id);
    if (isPano) {
      return { wallId: id, lengthM: wallLen, panoramic: true, rawWallM2: ZERO, assignedOpeningM2: ZERO };
    }
    const assigned = assignedPerWall.get(id) ?? ZERO;
    const raw = sub(mul(wallLen, H), assigned);
    if (isNegative(raw)) {
      warnings.push({
        code: "OPENING_EXCEEDS_WALL",
        subject: id,
        message: `assigned openings exceed the area of wall ${id}`,
      });
    }
    return { wallId: id, lengthM: wallLen, panoramic: false, rawWallM2: raw, assignedOpeningM2: assigned };
  });

  const sumRaw = walls.reduce((acc, w) => add(acc, w.rawWallM2), ZERO);
  const rawNet = sub(sumRaw, unassignedDeduction);
  const wallNet = isNegative(rawNet) ? ZERO : rawNet;

  if (isNegative(rawNet)) {
    warnings.push({
      code: "OPENINGS_EXCEED_AREA",
      subject: "room",
      message: `openings (${deductedTotal}) exceed the wall surface; net is guarded at 0`,
    });
  }

  const anyPanorama = panorama.n !== 0n;
  const hasUnassigned = unassignedDeduction.n !== 0n;
  const unassigned = groups.filter(
    (g) => g.count > 0 && !g.wallId && g.widthM && g.heightM,
  );
  const allConfirmedOutside =
    unassigned.length > 0 && unassigned.every((g) => g.confirmedOutsidePanorama === true);
  let preliminary = false;
  if (anyPanorama && hasUnassigned && !allConfirmedOutside) {
    preliminary = true;
    if (panoramic.size === WALL_IDS.length) {
      warnings.push({
        code: "ALL_WALLS_PANORAMIC_UNASSIGNED_OPENINGS",
        subject: "room",
        message: "all walls are panoramic; unassigned opening groups must be distributed or removed (no double deduction)",
      });
    } else {
      warnings.push({
        code: "UNASSIGNED_OPENINGS_WITH_PANORAMA",
        subject: "room",
        message: "unassigned opening groups with a panorama present: confirm they sit outside the panorama or attach them to walls; result is preliminary",
      });
    }
  }

  if (wallNet.n === 0n) {
    warnings.push({
      code: "NO_WALL_SURFACE",
      subject: "room",
      message: "surface absent: wall net area is zero",
    });
  }

  return {
    perimeterM: perimeter,
    wallGrossM2: wallGross,
    floorM2: floor,
    ceilingM2: ceiling,
    panoramaM2: panorama,
    rawNetM2: rawNet,
    wallNetM2: wallNet,
    openingsDeductedM2: deductedTotal,
    walls,
    warnings,
    preliminary,
  };
}

function wallLength(id: WallId, L: Rat, W: Rat): Rat {
  return id === "L1" || id === "L2" ? L : W;
}

/** Opening area of a group for display/trace (actual deduction may differ on panorama). */
export function openingGroupAreaM2(group: OpeningGroupInput): Rat {
  if (group.count === 0 || !group.widthM || !group.heightM) return ZERO;
  return mul(mul(group.widthM, group.heightM), fromInt(BigInt(group.count)));
}
