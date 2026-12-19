/**
 * Result work-group titles (v7 stage A): extracted from ResultScreen so the
 * mapping is testable in isolation. The paint calculator "PA" must not fall
 * into the tile branch — its group heading reads "Painting".
 */

import { t } from "../../i18n";
import type { WorkRecord } from "../../data/db";

/** Localized group title for a work record's calculator kind. */
export function workTitleOf(work: Pick<WorkRecord, "calculator">): string {
  return t(work.calculator === "PL" ? "work.plaster" : work.calculator === "TI" ? "work.tile" : "work.paint");
}
