/**
 * Shared bits of the room calculator forms: the work draft shape, the layer
 * clamp, the money display helpers and the inline price field (v7 stage A).
 */

import { useState } from "react";
import type { ManualEditData } from "../../data/db";
import type { AdjustmentsParams, WorkParams } from "../model/workflow";
import { formatMinorPlain } from "../model/format";
import { parseMoneyMinor } from "../model/workflow";
import { MoneyField } from "../components";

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

/**
 * Inline price field inside a work form (v7 stage A): pre-filled from the
 * price list, kept as a local draft while typing, and written through to the
 * price list on every valid value ("25", "25.50", "25,50", "$25"). An invalid
 * input shows the MoneyField error and never commits.
 */
export function InlinePriceField({
  label,
  priceMinor,
  onPrice,
}: {
  label: string;
  /** Current price list value in minor units; null = not priced yet. */
  priceMinor: number | null;
  onPrice: (minor: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayed = draft ?? (priceMinor === null ? "" : minorToDollar(priceMinor));
  return (
    <MoneyField
      label={label}
      value={displayed}
      placeholder={priceMinor === null ? "25.50" : ""}
      onChange={(v) => {
        setDraft(v);
        const minor = dollarToMinor(v);
        if (minor !== null) onPrice(minor);
      }}
    />
  );
}
