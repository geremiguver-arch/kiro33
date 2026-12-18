/**
 * Versioned region registry (TZ §2 F-14, §6.2, REG-DATA). All region-dependent
 * settings come from this table — never from conditions on the UI language in
 * components. A new region is added by configuration here plus its catalog,
 * with no formula changes.
 *
 * The UI language never determines the region, currency, prices, tax or units
 * (REG-T-US): a Polish- or Spanish-language UI still resolves region US on a
 * new device. uk-UA is a number/date formatting profile, not a UI language.
 *
 * Proposed tax rates are starting configurations, not tax liability: the user
 * confirms or edits the rate per estimate (§6.2). rateCheckedAt/rateSource
 * record when the proposal was verified and against which source.
 */

export type RegionId = "US" | "UA" | "RU" | "PL";
export type CurrencyCode = "USD" | "UAH" | "RUB" | "PLN";
export type TaxType = "SALES_TAX" | "VAT";
export type TaxMode = "NONE" | "EXCLUSIVE" | "INCLUSIVE";
export type UnitSystem = "imperial" | "metric";
/** UI language locale (I18N-01); independent from the region profile. */
export type UiLocale = "en-US" | "es-US" | "ru-RU" | "pl-PL";

/** Formatting profile for numbers and dates (F-14, I18N-01). */
export type FormatLocale = "en-US" | "uk-UA" | "ru-RU" | "pl-PL";

export interface RegionProfile {
  readonly region: RegionId;
  readonly currency: CurrencyCode;
  /** Minor units per major unit (ISO 4217); 2 for all four MVP currencies. */
  readonly minorUnits: 2;
  readonly defaultUnitSystem: UnitSystem;
  readonly formatLocale: FormatLocale;
  readonly taxType: TaxType;
  /** Regional proposal; null where the user must supply the rate (US sales tax). */
  readonly defaultTaxRatePct: number | null;
  readonly allowedTaxModes: readonly TaxMode[];
  /** Mode assumed when the user switches tax on (§6.2 starting configuration). */
  readonly defaultTaxModeOnEnable: Extract<TaxMode, "EXCLUSIVE">;
  readonly catalogId: string;
  /** Date the proposed rate was verified (§6.2), calendar YYYY-MM-DD. */
  readonly rateCheckedAt: string;
  /** Verification source for the proposed rate (§6.2). */
  readonly rateSource: string;
}

export const REGION_REGISTRY_VERSION = "2.0.0";

const TZ_REV_1_2 = "TZ_SmetaMaster rev 1.2 (2026-12-18) §6.2";

export const REGION_REGISTRY: Readonly<Record<RegionId, RegionProfile>> = {
  US: {
    region: "US",
    currency: "USD",
    minorUnits: 2,
    defaultUnitSystem: "imperial",
    formatLocale: "en-US",
    taxType: "SALES_TAX",
    defaultTaxRatePct: null,
    allowedTaxModes: ["NONE", "EXCLUSIVE"],
    defaultTaxModeOnEnable: "EXCLUSIVE",
    catalogId: "catalog-US",
    rateCheckedAt: "2026-12-18",
    rateSource: "user-supplied per estimate (rate varies by jurisdiction)",
  },
  UA: {
    region: "UA",
    currency: "UAH",
    minorUnits: 2,
    defaultUnitSystem: "metric",
    formatLocale: "uk-UA",
    taxType: "VAT",
    defaultTaxRatePct: 20,
    allowedTaxModes: ["NONE", "EXCLUSIVE", "INCLUSIVE"],
    defaultTaxModeOnEnable: "EXCLUSIVE",
    catalogId: "catalog-UA",
    rateCheckedAt: "2026-12-18",
    rateSource: TZ_REV_1_2,
  },
  RU: {
    region: "RU",
    currency: "RUB",
    minorUnits: 2,
    defaultUnitSystem: "metric",
    formatLocale: "ru-RU",
    taxType: "VAT",
    // 22% from 01.01.2026 (ФНС, TZ §6.2 [S09]); 20% is a test configuration only.
    defaultTaxRatePct: 22,
    allowedTaxModes: ["NONE", "EXCLUSIVE", "INCLUSIVE"],
    defaultTaxModeOnEnable: "EXCLUSIVE",
    catalogId: "catalog-RU",
    rateCheckedAt: "2026-12-18",
    rateSource: `${TZ_REV_1_2} [S09]`,
  },
  PL: {
    region: "PL",
    currency: "PLN",
    minorUnits: 2,
    defaultUnitSystem: "metric",
    formatLocale: "pl-PL",
    taxType: "VAT",
    defaultTaxRatePct: 23,
    allowedTaxModes: ["NONE", "EXCLUSIVE", "INCLUSIVE"],
    defaultTaxModeOnEnable: "EXCLUSIVE",
    catalogId: "catalog-PL",
    rateCheckedAt: "2026-12-18",
    rateSource: TZ_REV_1_2,
  },
};

export const REGION_IDS: readonly RegionId[] = ["US", "UA", "RU", "PL"];

/** Resolves a region id safely; anything unknown falls back to US (F-14). */
export function regionProfile(region: string | null | undefined): RegionProfile {
  const id: RegionId = region === "UA" || region === "RU" || region === "PL" ? region : "US";
  return REGION_REGISTRY[id];
}

/** UI languages with self-names (F-14: English, Español, Русский, Polski). */
export const UI_LANGUAGES: readonly { readonly locale: UiLocale; readonly selfName: string }[] = [
  { locale: "en-US", selfName: "English" },
  { locale: "es-US", selfName: "Español" },
  { locale: "ru-RU", selfName: "Русский" },
  { locale: "pl-PL", selfName: "Polski" },
];
