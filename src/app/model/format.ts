/**
 * Deterministic money and number formatting per regional formatLocale
 * (F-14, I18N-01). TZ §3 allows "Intl.NumberFormat or an equivalent"; this
 * implementation is the equivalent — exact integer minor units, no float,
 * stable separators across platforms (Intl grouping varies by ICU version).
 *
 * Locales: en-US groups with "," and a "." decimal separator; uk-UA, ru-RU
 * and pl-PL group with a space and use ",". Ambiguous symbols are shown as
 * the ISO code (TZ I18N-01); the four MVP currency symbols are unambiguous.
 */

import type { MinorUnit } from "../../core/money";
import type { CurrencyCode, FormatLocale } from "../../data/regions";

const CURRENCY_DISPLAY: Readonly<Record<CurrencyCode, { readonly symbol: string; readonly prefix: boolean }>> = {
  USD: { symbol: "$", prefix: true },
  UAH: { symbol: "₴", prefix: true },
  RUB: { symbol: "₽", prefix: false },
  PLN: { symbol: "zł", prefix: false },
};

/** Integer → grouped digits with narrow spaces every 3 (uk/ru/pl profile). */
function groupDigits(digits: string, separator: string): string {
  let out = "";
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += separator;
    out += digits[i];
  }
  return out;
}

export function formatMoneyMinor(
  value: MinorUnit | null,
  currency: CurrencyCode,
  formatLocale: FormatLocale,
): string {
  if (value === null) return "—";
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const major = abs / 100n;
  const minor = (abs % 100n).toString().padStart(2, "0");

  const enStyle = formatLocale === "en-US";
  const grouped = groupDigits(major.toString(), enStyle ? "," : " ");
  const body = enStyle ? `${grouped}.${minor}` : `${grouped},${minor}`;
  const { symbol, prefix } = CURRENCY_DISPLAY[currency];
  const signed = negative ? "-" : "";
  return prefix ? `${signed}${symbol}${body}` : `${signed}${body}${symbol}`;
}

/** Amount in the display currency of a project; the dash renders null (N-04). */
export function formatProjectMoney(value: MinorUnit | null, currency: CurrencyCode, formatLocale: string): string {
  const locale = (["en-US", "uk-UA", "ru-RU", "pl-PL"] as const).includes(formatLocale as FormatLocale)
    ? (formatLocale as FormatLocale)
    : "en-US";
  return formatMoneyMinor(value, currency, locale);
}

/**
 * Integer minor units → plain decimal major string ("1234.56") for price
 * input fields: exact bigint arithmetic, no float division — correct for
 * any magnitude including ≥ 2^53 minor units.
 */
export function formatMinorPlain(value: MinorUnit): string {
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const major = abs / 100n;
  const minor = (abs % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${major}.${minor}`;
}

/**
 * Medium localized date for a UTC ISO timestamp (v4): the trash screen shows
 * each record's deletion date next to the auto-purge countdown. Formatted in
 * the active UI locale; the deterministic date parts come from Intl.
 */
export function formatDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(new Date(iso));
}

/**
 * Human-readable byte size for the storage estimate (v3). Locale-neutral by
 * design: the number matches the en-US digit shapes used across the app and
 * the unit names are international ("MB", "GB") — no per-locale resource.
 */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
