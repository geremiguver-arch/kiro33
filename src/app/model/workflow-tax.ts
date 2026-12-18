/**
 * Project tax domain ("налоги"): the stored project tax snapshot mapped to
 * the engine spec (§6.2 — the snapshot is authoritative, never auto-derived).
 */

import type { TaxSpec } from "../../core/tax";
import { parseUserNumber } from "../../core/units";
import type { ProjectRecord } from "../../data/db";

/** Project tax snapshot → the engine spec (§6.2: the snapshot is authoritative). */
export function projectTaxSpec(project: ProjectRecord): TaxSpec {
  const rate = project.taxRatePct;
  const parsed = rate !== null ? parseUserNumber(rate, 2) : null;
  return {
    type: project.taxType,
    mode: project.taxMode,
    ratePct: parsed !== null && parsed.ok ? parsed.value : null,
  };
}
