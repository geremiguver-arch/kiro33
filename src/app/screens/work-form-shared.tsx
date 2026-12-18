/**
 * Shared bits of the room calculator forms: the work draft shape, the layer
 * clamp and the money display helpers (bigint formatter in, strict parse out).
 */

import type { ManualEditData } from "../../data/db";
import type { AdjustmentsParams, WorkParams } from "../model/workflow";
import { formatMinorPlain } from "../model/format";
import { parseMoneyMinor } from "../model/workflow";

export interface WorkDraft {
  workUuid: string;
  calculator: "PL" | "TI" | "PA";
  params: WorkParams;
  adjustments: AdjustmentsParams;
  manualEdits: ManualEditData[];
}


/** Mirrors the layer clamp in readWorkParams (workflow). */
export const LAYERS_MAX = 30;

/** Price input display via the shared bigint formatter — no float division. */
export function minorToDollar(minor: number): string {
  return formatMinorPlain(BigInt(minor));
}

export function dollarToMinor(raw: string): number | null {
  return raw.trim() === "" ? null : parseMoneyMinor(raw);
}
