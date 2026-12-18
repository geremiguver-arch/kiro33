/**
 * JSON snapshots of calculation results (F-12). Core values are exact
 * rationals on bigint; JSON has no bigint, so the snapshot wire form tags
 * them `{"__bigint": "…"}` and revives them losslessly on reload.
 */

import { fromExactQty, toExactQty, type ExactQty, type Rat } from "../../core/rational";
import type { CalcResult, EstimateLine, EstimateSummary } from "../../core/calc";

type JsonSafe = string | number | boolean | null | readonly JsonSafe[] | { readonly [key: string]: JsonSafe };

/** Converts a computed estimate tree into JSON-safe data (bigint → tagged). */
function toJsonSafe(value: unknown): JsonSafe {
  if (typeof value === "bigint") return { __bigint: value.toString() };
  if (Array.isArray(value)) return value.map(toJsonSafe);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toJsonSafe(v)]));
  }
  if (value === undefined) return null;
  return value as JsonSafe;
}

function isTaggedBigint(value: object): boolean {
  return "__bigint" in value && typeof (value as { __bigint: unknown }).__bigint === "string";
}

/**
 * Summaries stored before the tax engine (§6.2) lack the tax fields; they
 * normalize to taxMode NONE — the pre-tax behavior — so every consumer sees
 * a complete EstimateSummary.
 */
function normalizeSummary(summary: Record<string, unknown>): Record<string, unknown> {
  if (summary["taxMode"] === undefined) {
    summary["taxMode"] = "NONE";
    summary["taxTotalMinor"] = 0n;
    summary["taxIncluded"] = false;
    summary["totalMinor"] = summary["docNetMinor"] ?? null;
  }
  return summary;
}

function fromJsonSafe(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(fromJsonSafe);
  if (value !== null && typeof value === "object") {
    if (isTaggedBigint(value)) return BigInt((value as { __bigint: string }).__bigint);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fromJsonSafe(v)]));
  }
  return value;
}

export interface WorkSnapshot {
  readonly base: CalcResult;
  readonly effective: readonly EstimateLine[];
  readonly summary: EstimateSummary;
}

export function serializeSnapshot(
  base: CalcResult,
  effective: readonly EstimateLine[],
  summary: EstimateSummary,
): string {
  return JSON.stringify(toJsonSafe({ base, effective, summary }));
}

/** Parses a stored snapshot; returns null on corrupt data (recompute instead). */
export function parseSnapshot(json: string): WorkSnapshot | null {
  try {
    const revived = fromJsonSafe(JSON.parse(json)) as Partial<WorkSnapshot>;
    if (
      !revived ||
      typeof revived !== "object" ||
      !Array.isArray(revived.effective) ||
      typeof revived.summary !== "object" ||
      revived.summary === null
    ) {
      return null;
    }
    normalizeSummary(revived.summary as unknown as Record<string, unknown>);
    return revived as WorkSnapshot;
  } catch {
    return null;
  }
}

/** Rat → ExactQty wire form, for callers building snapshots by hand. */
export function ratToQty(r: Rat): ExactQty {
  return toExactQty(r);
}

export { fromExactQty };
