/**
 * UI workflow over the calculation core — the single source of numbers for
 * every screen (TZ §12). No component recomputes anything: screens render
 * `computeWorkEstimate` output, and manual edits (F-11) transform core lines
 * into effective lines whose totals flow through the core summarizer.
 *
 * Unit policy (F-14, N-01): every physical value is stored in the project's
 * display unit system and converted through the exact factor table only once,
 * on the way to the SI core. Imperial projects store ft/in/lb params and
 * dimensions (the US profile); metric projects store m/mm/kg directly. The
 * unit system rides on the work params (copied from the project at creation),
 * so a saved project always recomputes in its own system regardless of the
 * current app settings.
 *
 * Domain split (public API unchanged — this module re-exports it):
 *   workflow-tax      — project tax snapshot → engine spec (налоги)
 *   workflow-params   — stored JSON params: types, defaults, safe re-typing
 *   workflow-estimate — geometry, core inputs, effective estimate (смета)
 *   workflow-edits    — manual edits over core lines (правки)
 *   workflow-totals   — reload path, project totals, money display
 * The project snapshot types themselves live in snapshot.ts (снимок).
 */

export * from "./workflow-tax";
export * from "./workflow-params";
export * from "./workflow-estimate";
export * from "./workflow-edits";
export * from "./workflow-totals";
export type { WallId } from "../../core/geometry";
