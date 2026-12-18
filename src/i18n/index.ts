/**
 * Runtime locale registry (stage 3, I18N-01/T01): the typed en-US base plus
 * the full es/ru/pl dictionaries. `t` resolves against the active UI locale;
 * switching is a plain store update — no reload, no region coupling
 * (REG-T-US: the UI language never determines region, currency, prices,
 * tax or units). The React shell subscribes and re-renders on change.
 */

import { enUS, GROUP_LABEL_KEYS, type Dictionary, type MessageKey } from "./en-US";
import { es } from "./es";
import { ru } from "./ru";
import { pl } from "./pl";
import type { UiLocale } from "../data/regions";

export type { Dictionary, MessageKey };
export { enUS, GROUP_LABEL_KEYS };

const LOCALES: Readonly<Record<UiLocale, Dictionary>> = {
  "en-US": enUS,
  "es-US": es,
  "ru-RU": ru,
  "pl-PL": pl,
};

let active: UiLocale = "en-US";
const listeners = new Set<() => void>();

export function getUiLocale(): UiLocale {
  return active;
}

/**
 * META-L10N: the document language follows the UI locale — set at boot and
 * on every switch, so assistive tech and the browser match the active UI.
 * Guarded: the module also runs in node tests, where `document` is absent.
 */
function applyDocumentLang(locale: UiLocale): void {
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}
applyDocumentLang(active);

/** Switches the UI language at runtime; subscribers re-render, no reload. */
export function setUiLocale(locale: UiLocale): void {
  if (locale === active) return;
  active = locale;
  applyDocumentLang(locale);
  for (const listener of listeners) listener();
}

/** useSyncExternalStore-compatible subscription to locale changes. */
export function subscribeUiLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Resolves a typed key against the active UI locale, with {param} filling. */
export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const template = LOCALES[active][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = params[name];
    return value === undefined ? `{${name}}` : String(value);
  });
}
