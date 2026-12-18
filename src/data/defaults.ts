/**
 * US regional defaults and demo data (TZ F-14, GEO-02).
 * Demo values are placeholders, never building norms; prices are demo-priced
 * and flagged as such in the UI.
 */

import { fromDecimalString, fromInt, type Rat } from "../core/rational";
import { lengthToM, massToKg } from "../core/units";

export const REGION_US = {
  region: "US",
  currency: "USD",
  minorUnits: 2,
  unitSystem: "imperial",
  formatLocale: "en-US",
  taxType: "SALES_TAX",
} as const;

/** US demo door: 36 × 80 in (GEO-02). */
export const US_DOOR = { widthIn: fromInt(36n), heightIn: fromInt(80n) } as const;
/** US demo window: 48 × 36 in (GEO-02). */
export const US_WINDOW = { widthIn: fromInt(48n), heightIn: fromInt(36n) } as const;

export function usDoorWidthM(): Rat {
  return lengthToM(US_DOOR.widthIn, "in").si;
}

export function usDoorHeightM(): Rat {
  return lengthToM(US_DOOR.heightIn, "in").si;
}

export function usWindowWidthM(): Rat {
  return lengthToM(US_WINDOW.widthIn, "in").si;
}

export function usWindowHeightM(): Rat {
  return lengthToM(US_WINDOW.heightIn, "in").si;
}

/** US demo mix bag: 50 lb (F-14 catalog packaging). */
export function usBagKg(): Rat {
  return massToKg(fromDecimalString("50"), "lb").si;
}

/**
 * Demo price list (F-10): local materials with placeholder demo prices,
 * integer minor units (cents). Demo values are flagged as such in the UI
 * and are user-editable; they are never building norms.
 */
export interface PriceItemDefault {
  id: string;
  priceMinor: number;
}

export const DEFAULT_PRICE_LIST: readonly PriceItemDefault[] = [
  { id: "plaster-mix-bag", priceMinor: 2550 },
  { id: "primer-pack", priceMinor: 1800 },
  { id: "beacons", priceMinor: 120 },
  { id: "mesh-roll", priceMinor: 3200 },
  { id: "tile-floor-box", priceMinor: 2800 },
  { id: "tile-wall-box", priceMinor: 2400 },
  { id: "glue-bag", priceMinor: 1650 },
  { id: "grout-pack", priceMinor: 1200 },
  // Paint calculator (PA, v4 stage 3): demo prices per the PA-T03-US rate
  // shape (paint $38.50/US gal, putty bag demo-priced). Demo values, never norms.
  { id: "paint-pack", priceMinor: 3850 },
  { id: "putty-bag", priceMinor: 1400 },
];

/** Demo consumption for the US-01 scenario: 8 lb/(sq ft·in) — a test norm, not a standard. */
export function usDemoQLbPerFt2PerIn(): Rat {
  return fromDecimalString("8");
}
