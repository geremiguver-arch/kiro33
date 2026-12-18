/**
 * Price list CSV import/export (v4 stage 4). Columns: name (позиция),
 * category, price, unit; an `id` column is written on export and accepted on
 * import so an exported file re-imports losslessly.
 *
 * Format decisions (documented in SPEC.md, v4 stage 4):
 * - Delimiter: `,` or `;` — detected per file by which separator appears in
 *   more data lines. The decimal separator follows the delimiter: a `;`-file
 *   may write decimal commas (uk/ru/pl spreadsheets), a `,`-file uses the
 *   dot; writing both separators in one cell is a hard error (ambiguous).
 * - Price: a pure integer is minor units (the app's storage form — this is
 *   what export writes, which makes the round-trip exact); a decimal value
 *   is major units (dollars) converted half-up to minor.
 * - Mode: «replace» clears the price list, «add» merges by id — the same
 *   ConfirmDialog pattern as the backup import (§9.3).
 */

import { db, type PriceItemRecord } from "./db";
import { nowIso } from "./repo";
import { fromDecimalString, fromInt, mul, roundHalfUpBigInt } from "../core/rational";

/** Column headers recognized on import (case/latin/cyrillic). */
const HEADER_NAMES: Readonly<Record<PriceCsvColumn, readonly string[]>> = {
  id: ["id"],
  name: ["name", "название", "позиция", "наименование"],
  category: ["category", "категория"],
  price: ["price", "цена", "стоимость"],
  unit: ["unit", "единица", "ед", "ед."],
};

type PriceCsvColumn = "id" | "name" | "category" | "price" | "unit";

const COLUMN_ORDER: readonly PriceCsvColumn[] = ["id", "name", "category", "price", "unit"];

export type PriceCsvRowReason = "MISSING_NAME" | "BAD_PRICE" | "DUPLICATE_IN_FILE" | "TOO_FEW_COLUMNS";

export interface PriceCsvRejected {
  /** 1-based file line number (header included). */
  readonly line: number;
  readonly reason: PriceCsvRowReason;
  readonly raw: string;
}

export interface PriceCsvRow {
  /** Stable id: from the id column or derived from the name (slug). */
  readonly id: string;
  readonly name: string;
  readonly category: string | null;
  readonly unit: string | null;
  /** Integer minor units; integers pass through, decimals convert half-up. */
  readonly priceMinor: number;
}

export interface PriceCsvParseResult {
  readonly delimiter: "," | ";";
  readonly hadHeader: boolean;
  readonly rows: readonly PriceCsvRow[];
  readonly rejected: readonly PriceCsvRejected[];
}

// ---------------------------------------------------------------------------
// Parsing primitives (pure)
// ---------------------------------------------------------------------------

/** Counts delimiters outside quotes; ties go to the first one seen in the file. */
export function detectDelimiter(text: string): "," | ";" {
  let commas = 0;
  let semicolons = 0;
  let first: "," | ";" | null = null;
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === ",") {
      commas += 1;
      first ??= ",";
    } else if (!quoted && ch === ";") {
      semicolons += 1;
      first ??= ";";
    }
  }
  if (semicolons > commas) return ";";
  if (commas > semicolons) return ",";
  return first ?? ",";
}

/** Splits one CSV line honoring double-quote escaping ("" = literal "). */
export function splitCsvLine(line: string, delimiter: "," | ";"): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else quoted = false;
      } else current += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      cells.push(current);
      current = "";
    } else current += ch;
  }
  cells.push(current);
  return cells;
}

/** CSV field escaping: quote when the text carries the delimiter, a quote or a newline. */
export function csvEscape(value: string): string {
  return /[";\r\n,]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

/**
 * Price cell → integer minor units. Pure integer = minor units (the export
 * form); decimal = major units (half-up to minor). Decimal comma is accepted
 * when the dot is absent and vice versa; both present is ambiguous → null.
 * Spaces and a leading currency symbol are tolerated and stripped.
 */
export function parsePriceCell(raw: string): number | null {
  let s = raw.trim().replace(/^\$/, "").replace(/₴|₽|zł/gi, "").replace(/\s+/g, "");
  if (s === "") return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  if (hasDot && hasComma) return null;
  if (hasComma) s = s.replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  if (!hasDot && !hasComma) {
    const minor = Number(s);
    return Number.isSafeInteger(minor) && minor >= 0 ? minor : null;
  }
  try {
    const major = fromDecimalString(s);
    const minor = roundHalfUpBigInt(mul(major, fromInt(100n)));
    return minor >= 0n && minor <= Number.MAX_SAFE_INTEGER ? Number(minor) : null;
  } catch {
    return null;
  }
}

/** Name → stable slug id ("Гипс 25кг" → "gips-25kg"); empty on no letters/digits. */
export function nameToSlugId(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    // Cyrillic maps through a small transliteration table so ids are ASCII.
    .replace(/[а-яё]/g, (ch) => CYR_TRANSLIT[ch] ?? "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug;
}

const CYR_TRANSLIT: Readonly<Record<string, string>> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch",
  ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
};

function isHeaderRow(cells: readonly string[]): boolean {
  const lowered = cells.map((c) => c.trim().toLowerCase());
  let matches = 0;
  for (const names of Object.values(HEADER_NAMES)) {
    if (lowered.some((c) => names.includes(c))) matches += 1;
  }
  return matches >= 2;
}

/** Column order from a header row; unknown columns are ignored. */
function mapHeaderColumns(cells: readonly string[]): (PriceCsvColumn | null)[] {
  const lowered = cells.map((c) => c.trim().toLowerCase());
  return lowered.map((cell) => {
    for (const column of COLUMN_ORDER) {
      if (HEADER_NAMES[column].includes(cell)) return column;
    }
    return null;
  });
}

// ---------------------------------------------------------------------------
// File-level parse (pure): rows, per-line rejections, header detection
// ---------------------------------------------------------------------------

export function parsePriceCsv(text: string): PriceCsvParseResult {
  const delimiter = detectDelimiter(text);
  const lines = text.split(/\r\n|\n|\r/).filter((l) => l.trim() !== "");
  const rows: PriceCsvRow[] = [];
  const rejected: PriceCsvRejected[] = [];
  const seenIds = new Set<string>();

  // Without a header the layout is the task's four columns: name, category,
  // price, unit (id is our export extension, never positional).
  let columns: (PriceCsvColumn | null)[] = ["name", "category", "price", "unit"];
  let startIndex = 0;
  if (lines[0] !== undefined && isHeaderRow(splitCsvLine(lines[0], delimiter))) {
    columns = mapHeaderColumns(splitCsvLine(lines[0], delimiter));
    startIndex = 1;
  }

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i]!;
    const cells = splitCsvLine(line, delimiter);
    const get = (column: PriceCsvColumn): string | null => {
      const index = columns.indexOf(column);
      return index >= 0 ? (cells[index]?.trim() ?? null) : null;
    };
    const name = get("name");
    const priceRaw = get("price");
    if (name === null || name === "" || priceRaw === null || priceRaw === "") {
      rejected.push({ line: i + 1, reason: "TOO_FEW_COLUMNS", raw: line });
      continue;
    }
    const priceMinor = parsePriceCell(priceRaw);
    if (priceMinor === null) {
      rejected.push({ line: i + 1, reason: "BAD_PRICE", raw: line });
      continue;
    }
    const idRaw = get("id");
    const id = idRaw !== null && idRaw !== "" ? idRaw : nameToSlugId(name);
    if (id === "" ) {
      rejected.push({ line: i + 1, reason: "MISSING_NAME", raw: line });
      continue;
    }
    if (seenIds.has(id)) {
      rejected.push({ line: i + 1, reason: "DUPLICATE_IN_FILE", raw: line });
      continue;
    }
    seenIds.add(id);
    const category = get("category");
    const unit = get("unit");
    rows.push({
      id,
      name,
      category: category !== null && category !== "" ? category : null,
      unit: unit !== null && unit !== "" ? unit : null,
      priceMinor,
    });
  }
  return { delimiter, hadHeader: startIndex === 1, rows, rejected };
}

// ---------------------------------------------------------------------------
// Apply + export (effects)
// ---------------------------------------------------------------------------

export type PriceImportMode = "replace" | "add";

/**
 * Applies parsed rows in ONE transaction: replace clears the price list
 * first, add merges by id (price/name/category/unit updated, rev bumped).
 * A failure leaves the previous list intact.
 */
export async function applyPriceCsv(parsed: PriceCsvParseResult, mode: PriceImportMode): Promise<number> {
  const ts = nowIso();
  await db.transaction("rw", db.priceList, async () => {
    if (mode === "replace") await db.priceList.clear();
    const existing = await db.priceList.toArray();
    const byId = new Map(existing.map((item) => [item.id, item]));
    const records: PriceItemRecord[] = parsed.rows.map((row) => {
      const prior = byId.get(row.id);
      return {
        id: row.id,
        rev: (prior?.rev ?? 0) + 1,
        priceMinor: row.priceMinor,
        updatedAt: ts,
        name: row.name,
        ...(row.category !== null ? { category: row.category } : {}),
        ...(row.unit !== null ? { unit: row.unit } : {}),
      };
    });
    await db.priceList.bulkPut(records);
  });
  return parsed.rows.length;
}

/** Full price list → CSV text (lossless: integer minor-unit prices, id column). */
export async function exportPriceCsv(): Promise<string> {
  const items = await db.priceList.toArray();
  const header = COLUMN_ORDER.join(",");
  const lines = items
    .slice()
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((item) =>
      [item.id, item.name ?? item.id, item.category ?? "", String(item.priceMinor), item.unit ?? ""]
        .map((cell) => csvEscape(cell))
        .join(","),
    );
  return [header, ...lines].join("\r\n") + "\r\n";
}
