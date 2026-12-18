/**
 * I18N-T01 (stage 3, DEV_FIXES п.1): locale completeness. The es/ru/pl
 * dictionaries are typed as Dictionary (Record<MessageKey, string>) — the
 * TypeScript build already fails on any missing or extra key; this test pins
 * the runtime structure too: identical key sets, non-empty values, identical
 * {placeholder} sets, plus the runtime language switch without a reload.
 */

import { describe, expect, it } from "vitest";
import { enUS, GROUP_LABEL_KEYS, type Dictionary } from "./en-US";
import { es } from "./es";
import { ru } from "./ru";
import { pl } from "./pl";
import { getUiLocale, setUiLocale, subscribeUiLocale, t } from "./index";
import { UI_LANGUAGES } from "../data/regions";

const DICTIONARIES = { "en-US": enUS, "es-US": es, "ru-RU": ru, "pl-PL": pl } as const;
const BASE_KEYS = Object.keys(enUS).sort();

const TRANSLATED_CASES: readonly { readonly locale: "es-US" | "ru-RU" | "pl-PL"; readonly dict: Dictionary }[] = [
  { locale: "es-US", dict: es },
  { locale: "ru-RU", dict: ru },
  { locale: "pl-PL", dict: pl },
];

function placeholders(value: string): Set<string> {
  return new Set([...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? ""));
}

describe("I18N-T01: every locale carries the full key set", () => {
  for (const { locale, dict } of TRANSLATED_CASES) {
    it(`${locale}: identical key set to en-US (no missing, no extra)`, () => {
      expect(Object.keys(dict).sort()).toEqual(BASE_KEYS);
    });

    it(`${locale}: no empty or whitespace-only values`, () => {
      const values = dict as Record<string, string>;
      for (const key of BASE_KEYS) {
        expect(values[key]!.trim().length, key).toBeGreaterThan(0);
      }
    });

    it(`${locale}: every {placeholder} matches the en-US set`, () => {
      const values = dict as Record<string, string>;
      for (const key of BASE_KEYS) {
        expect(placeholders(values[key]!), key).toEqual(placeholders(enUS[key as keyof typeof enUS]));
      }
    });
  }

  it("every UI language offered in settings has a dictionary", () => {
    for (const lang of UI_LANGUAGES) {
      expect(Object.keys(DICTIONARIES), lang.locale).toContain(lang.locale);
    }
  });

  it("estimate group labels resolve in every locale", () => {
    for (const key of Object.values(GROUP_LABEL_KEYS)) {
      for (const { locale, dict } of TRANSLATED_CASES) {
        expect((dict as Record<string, string>)[key]!.length, `${locale}:${key}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("runtime language switch (no reload)", () => {
  it("t() follows setUiLocale immediately and notifies subscribers", () => {
    setUiLocale("en-US");
    expect(getUiLocale()).toBe("en-US");
    expect(t("nav.settings")).toBe(enUS["nav.settings"]);

    let notified = 0;
    const unsubscribe = subscribeUiLocale(() => {
      notified += 1;
    });

    setUiLocale("ru-RU");
    expect(getUiLocale()).toBe("ru-RU");
    expect(t("nav.settings")).toBe(ru["nav.settings"]);
    expect(t("projects.rooms", { count: 3 })).toBe(ru["projects.rooms"].replace("{count}", "3"));

    setUiLocale("es-US");
    expect(t("nav.settings")).toBe(es["nav.settings"]);
    expect(notified).toBe(2);

    unsubscribe();
    setUiLocale("en-US");
    expect(getUiLocale()).toBe("en-US");
  });

  it("all-locale smoke over the main screens' keys", () => {
    const screenKeys = [
      "app.title", "nav.projects", "nav.prices", "nav.settings", "result.title",
      "estimate.total", "room.summary", "work.plaster", "work.tile", "prices.title",
      "settings.title", "settings.language", "tax.VAT", "tax.SALES_TAX", "currency.label",
      "project.confirmAction", "project.status.confirmed", "pdf.draft", "backup.title",
      "quote.editorTab", "doc.totalRow", "doc.pageOf", "save.savedToast",
    ] as const;
    for (const dictCase of [...TRANSLATED_CASES, { locale: "en-US" as const, dict: enUS }]) {
      setUiLocale(dictCase.locale);
      for (const key of screenKeys) {
        const value = t(key);
        expect(value, `${dictCase.locale}:${key}`).toBe((dictCase.dict as Record<string, string>)[key]);
        expect(value.length, `${dictCase.locale}:${key}`).toBeGreaterThan(0);
      }
    }
    setUiLocale("en-US");
  });
});
