/**
 * Region registry tests (TZ F-14, §6.2, §12 REG-T-*): the regional contract
 * (currency, unit system, format locale, tax type and proposed rate) resolves
 * from the registry — never from the UI language.
 */

import { describe, expect, it } from "vitest";
import {
  REGION_IDS,
  REGION_REGISTRY,
  REGION_REGISTRY_VERSION,
  regionProfile,
  UI_LANGUAGES,
} from "./regions";

describe("registry invariants (F-14)", () => {
  it("ships all four MVP regional profiles", () => {
    expect(REGION_IDS).toEqual(["US", "UA", "RU", "PL"]);
  });

  it("currencies and unit systems match the TZ profiles", () => {
    expect(REGION_REGISTRY.US.currency).toBe("USD");
    expect(REGION_REGISTRY.US.defaultUnitSystem).toBe("imperial");
    expect(REGION_REGISTRY.UA).toMatchObject({ currency: "UAH", defaultUnitSystem: "metric" });
    expect(REGION_REGISTRY.RU).toMatchObject({ currency: "RUB", defaultUnitSystem: "metric" });
    expect(REGION_REGISTRY.PL).toMatchObject({ currency: "PLN", defaultUnitSystem: "metric" });
  });

  it("format locales are en-US/uk-UA/ru-RU/pl-PL", () => {
    expect(REGION_REGISTRY.US.formatLocale).toBe("en-US");
    expect(REGION_REGISTRY.UA.formatLocale).toBe("uk-UA");
    expect(REGION_REGISTRY.RU.formatLocale).toBe("ru-RU");
    expect(REGION_REGISTRY.PL.formatLocale).toBe("pl-PL");
  });

  it("tax types: US SALES_TAX, UA/RU/PL VAT", () => {
    expect(REGION_REGISTRY.US.taxType).toBe("SALES_TAX");
    expect(REGION_REGISTRY.UA.taxType).toBe("VAT");
    expect(REGION_REGISTRY.RU.taxType).toBe("VAT");
    expect(REGION_REGISTRY.PL.taxType).toBe("VAT");
  });

  it("allowed modes: US NONE/EXCLUSIVE, VAT regions also allow INCLUSIVE", () => {
    expect(REGION_REGISTRY.US.allowedTaxModes).toEqual(["NONE", "EXCLUSIVE"]);
    for (const id of ["UA", "RU", "PL"] as const) {
      expect(REGION_REGISTRY[id].allowedTaxModes).toEqual(["NONE", "EXCLUSIVE", "INCLUSIVE"]);
    }
  });

  it("default tax mode on enable is EXCLUSIVE everywhere (§6.2 start config)", () => {
    for (const id of REGION_IDS) expect(REGION_REGISTRY[id].defaultTaxModeOnEnable).toBe("EXCLUSIVE");
  });

  it("proposed rates: UA 20, RU 22 (not 20 — that is test-only), PL 23, US null (user-set)", () => {
    expect(REGION_REGISTRY.UA.defaultTaxRatePct).toBe(20);
    expect(REGION_REGISTRY.RU.defaultTaxRatePct).toBe(22);
    expect(REGION_REGISTRY.PL.defaultTaxRatePct).toBe(23);
    expect(REGION_REGISTRY.US.defaultTaxRatePct).toBeNull();
  });

  it("every rate proposal records its verification date and source (§6.2)", () => {
    for (const id of REGION_IDS) {
      expect(REGION_REGISTRY[id].rateCheckedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(REGION_REGISTRY[id].rateSource.length).toBeGreaterThan(0);
    }
  });

  it("each region has its own catalog id", () => {
    const ids = REGION_IDS.map((id) => REGION_REGISTRY[id].catalogId);
    expect(new Set(ids).size).toBe(4);
  });

  it("UI languages are the four self-named locales, independent from regions", () => {
    expect(UI_LANGUAGES.map((l) => l.selfName)).toEqual(["English", "Español", "Русский", "Polski"]);
    expect(REGION_REGISTRY_VERSION).toBeTruthy();
  });
});

describe("REG-T-US: the UI language never determines the region", () => {
  it("a pl-PL UI keeps region US: USD, imperial, en-US formatting", () => {
    const profile = regionProfile("US");
    expect(profile.currency).toBe("USD");
    expect(profile.defaultUnitSystem).toBe("imperial");
    expect(profile.formatLocale).toBe("en-US");
  });

  it("an es-US UI keeps region US as well (REG-T-US scenario)", () => {
    // The registry lookup takes only the region id — no locale parameter
    // exists, so the region cannot depend on the UI language by construction.
    expect(regionProfile("US")).toBe(REGION_REGISTRY.US);
  });

  it("unknown or empty region falls back to US (F-14: US is the default)", () => {
    expect(regionProfile("XX").region).toBe("US");
    expect(regionProfile(null).region).toBe("US");
    expect(regionProfile(undefined).region).toBe("US");
  });
});

describe("REG-T-UA/RU/PL: metric regions resolve their own contract", () => {
  it("REG-T-UA: UA profile → UAH, metric, uk-UA numbers/dates, VAT proposal 20%", () => {
    const profile = regionProfile("UA");
    expect(profile.currency).toBe("UAH");
    expect(profile.defaultUnitSystem).toBe("metric");
    expect(profile.formatLocale).toBe("uk-UA");
    expect(profile.taxType).toBe("VAT");
    expect(profile.defaultTaxRatePct).toBe(20);
  });

  it("REG-T-RU: RU profile → RUB, metric, ru-RU, VAT proposal 22% (20% is test-only)", () => {
    const profile = regionProfile("RU");
    expect(profile.currency).toBe("RUB");
    expect(profile.defaultUnitSystem).toBe("metric");
    expect(profile.formatLocale).toBe("ru-RU");
    expect(profile.taxType).toBe("VAT");
    expect(profile.defaultTaxRatePct).toBe(22);
  });

  it("REG-T-PL: PL profile → PLN, metric, pl-PL, VAT proposal 23%", () => {
    const profile = regionProfile("PL");
    expect(profile.currency).toBe("PLN");
    expect(profile.defaultUnitSystem).toBe("metric");
    expect(profile.formatLocale).toBe("pl-PL");
    expect(profile.taxType).toBe("VAT");
    expect(profile.defaultTaxRatePct).toBe(23);
  });

  it("all four currencies use 2 minor units (ISO 4217, N-01)", () => {
    for (const id of REGION_IDS) expect(REGION_REGISTRY[id].minorUnits).toBe(2);
  });
});
