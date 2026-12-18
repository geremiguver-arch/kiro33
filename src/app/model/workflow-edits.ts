/**
 * Manual edits domain ("правки", F-11): core lines transformed into effective
 * lines — suppress hides, fix overrides qty/price/unit, manual appends.
 */

import type { EstimateLine } from "../../core/calc";
import { type Rat, fromExactQty, fromInt, mul, roundHalfUpBigInt } from "../../core/rational";
import type { MinorUnit } from "../../core/money";
import type { ManualEditData } from "../../data/db";
import { rat } from "./workflow-params";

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
