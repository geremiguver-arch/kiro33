/**
 * Project procurement list ("список закупок", v4 stage 4): the purchase
 * summary across every room of a project. Same materials from different
 * rooms sum into one row; purchase counts are integer packs the core already
 * ceiled per work — sums of ceiled pack counts stay conservative (summing
 * the raw quantities and re-ceiling once would under-buy when several rooms
 * each need a fraction of a pack).
 *
 * Money follows TZ §6: MinorUnit (integer minor units), sums are exact.
 * Lines without a pack basis (labor, delivery, extras, manual lines) never
 * enter the purchase list — it lists what to buy, not what to bill.
 */

import type { MinorUnit } from "../../core/money";
import type { RoomRecord, WorkRecord } from "../../data/db";
import { estimateFromRecords } from "./workflow-totals";
import type { PriceMap } from "./workflow";

/** One purchase row: a catalog material summed over the whole project. */
export interface PurchaseRow {
  /** Price-list id (catalog identity — the merge key across rooms). */
  readonly priceId: string;
  /** Display name: the catalog label key (i18n) or the imported CSV name. */
  readonly label: string;
  /** Sale unit of the catalog item, e.g. "bag" (empty for pack-less rows). */
  readonly unit: string;
  /** Total integer packs to buy (sum of per-work ceiled packs). */
  readonly packs: bigint;
  /** Exact physical quantity summed across works (unit of `unit`). */
  readonly qtyExact: readonly { readonly n: bigint; readonly d: bigint }[];
  /** Sum of the per-room amounts (integer minor units); null when any
   * contributing line had no price (N-04: unknown price keeps quantity). */
  readonly amountMinor: MinorUnit | null;
  /** True when at least one contributing line had an unknown price. */
  readonly hasUnknownPrice: boolean;
}

export interface PurchaseList {
  readonly rows: readonly PurchaseRow[];
  /** Total over rows with a known price (MoneyMinor, exact sum). */
  readonly totalMinor: MinorUnit;
}

/**
 * Pure aggregation over project records. Each work is estimated with the
 * reload path (`estimateFromRecords`), so the list always agrees with the
 * screens; tax is irrelevant for purchase rows and stays NONE.
 */
export function projectPurchaseList(
  rooms: readonly RoomRecord[],
  works: readonly WorkRecord[],
  prices: PriceMap,
  priceLabel: (priceId: string) => string,
  priceUnit: (priceId: string) => string,
): PurchaseList {
  // Merge key: price id. Order of first appearance keeps a stable list.
  const order: string[] = [];
  const byId = new Map<string, { packs: bigint; qty: { n: bigint; d: bigint }[]; amount: MinorUnit | null; unknown: boolean }>();

  for (const room of rooms) {
    for (const work of works) {
      if (work.roomUuids[0] !== room.uuid) continue;
      const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices);
      for (const line of estimate.effective) {
        // Purchase basis: the core's post-ceil pack count. Lines without one
        // (labor/delivery/extras/manual) are not purchases.
        if (line.packs === null) continue;
        if (line.groupId !== "MATERIALS") continue;
        if (line.status === "zero" && line.packs === 0n) continue;
        const priceId = priceIdOfLabel(line.labelKey, prices);
        const bucket = byId.get(priceId);
        if (bucket === undefined) {
          order.push(priceId);
          byId.set(priceId, {
            packs: line.packs,
            qty: line.qtyExact !== null ? [{ n: line.qtyExact.n, d: line.qtyExact.d }] : [],
            amount: line.amountMinor,
            unknown: line.amountMinor === null,
          });
        } else {
          bucket.packs += line.packs;
          if (line.qtyExact !== null) bucket.qty.push({ n: line.qtyExact.n, d: line.qtyExact.d });
          bucket.amount = bucket.amount !== null && line.amountMinor !== null ? bucket.amount + line.amountMinor : null;
          bucket.unknown = bucket.unknown || line.amountMinor === null;
        }
      }
    }
  }

  const rows: PurchaseRow[] = order.map((priceId) => {
    const bucket = byId.get(priceId)!;
    return {
      priceId,
      label: priceLabel(priceId),
      unit: priceUnit(priceId),
      packs: bucket.packs,
      qtyExact: bucket.qty,
      amountMinor: bucket.amount,
      hasUnknownPrice: bucket.unknown,
    };
  });
  const totalMinor = rows.reduce((acc, row) => acc + (row.amountMinor ?? 0n), 0n);
  return { rows, totalMinor };
}

/**
 * Maps an estimate line to its price-list id. Core lines carry an i18n label
 * key; the catalog ids are a stable 1:1 mapping (the same ids the estimate
 * builders read prices by — see workflow-estimate buildXInput priceOf calls).
 * Manual/unknown labels keep the label as the identity, so distinct manual
 * materials never merge into one row.
 */
const LABEL_TO_PRICE_ID: Readonly<Record<string, string>> = {
  "line.plaster.mix": "plaster-mix-bag",
  "line.plaster.primer": "primer-pack",
  "line.plaster.beacons": "beacons",
  "line.plaster.mesh": "mesh-roll",
  "line.tile.floorBoxes": "tile-floor-box",
  "line.tile.wallBoxes": "tile-wall-box",
  "line.tile.floorGlue": "glue-bag",
  "line.tile.wallGlue": "glue-bag",
  "line.tile.grout": "grout-pack",
  "line.paint.paint": "paint-pack",
  "line.paint.primer": "primer-pack",
  "line.paint.putty": "putty-bag",
};

function priceIdOfLabel(labelKey: string, prices: PriceMap): string {
  const mapped = LABEL_TO_PRICE_ID[labelKey];
  return mapped !== undefined && prices.has(mapped) ? mapped : labelKey;
}
