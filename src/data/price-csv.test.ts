/**
 * Price CSV import/export (v4 stage 4): delimiter detection, decimal comma,
 * integer=minor / decimal=major price reading, per-line rejection reporting,
 * duplicates, empty file, apply in both modes, lossless export→import.
 */

import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "./db";
import { savePriceMinor } from "./repo";
import {
  applyPriceCsv,
  csvEscape,
  detectDelimiter,
  exportPriceCsv,
  nameToSlugId,
  parsePriceCell,
  parsePriceCsv,
  splitCsvLine,
} from "./price-csv";
import { DEFAULT_PRICE_LIST } from "./defaults";

beforeEach(async () => {
  await db.priceList.clear();
});

describe("price csv: parsing primitives", () => {
  it("detects the delimiter by occurrence count", () => {
    expect(detectDelimiter("a,b;c")).toBe(",");
    expect(detectDelimiter("a;b,c")).toBe(";");
    // Delimiters inside quotes do not count.
    expect(detectDelimiter('"a;b",c')).toBe(",");
  });

  it("splits a line with quoted cells and escaped quotes", () => {
    expect(splitCsvLine('a,"b;c","x""y"', ",")).toEqual(["a", "b;c", 'x"y']);
    expect(splitCsvLine("plain,line", ",")).toEqual(["plain", "line"]);
  });

  it("reads integer prices as minor units and decimals as major (dot and comma)", () => {
    expect(parsePriceCell("2550")).toBe(2550);
    expect(parsePriceCell("12.5")).toBe(1250);
    expect(parsePriceCell("12,5")).toBe(1250);
    expect(parsePriceCell("0.99")).toBe(99);
    expect(parsePriceCell("0,99")).toBe(99);
    // Half-up: 12.345 → 1235 (12.345 dollars = 1234.5 cents).
    expect(parsePriceCell("12.345")).toBe(1235);
    expect(parsePriceCell("$12.5")).toBe(1250);
    expect(parsePriceCell("")).toBeNull();
    expect(parsePriceCell("12.34.56")).toBeNull();
    expect(parsePriceCell("abc")).toBeNull();
    expect(parsePriceCell("-5")).toBeNull();
  });

  it("derives stable slug ids from names, including Cyrillic", () => {
    expect(nameToSlugId("Гипс 25кг")).toBe("gips-25kg");
    expect(nameToSlugId("Primer Pack")).toBe("primer-pack");
    expect(nameToSlugId("Гипс 25кг")).toBe(nameToSlugId("Гипс 25кг"));
  });
});

describe("price csv: file parse with per-line report", () => {
  it("parses an exported-form file (id, integer minor price)", () => {
    const csv = "id,name,category,price,unit\r\nplaster-mix-bag,Plaster mix,Bags,2550,bag\r\n";
    const result = parsePriceCsv(csv);
    expect(result.delimiter).toBe(",");
    expect(result.hadHeader).toBe(true);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ id: "plaster-mix-bag", name: "Plaster mix", category: "Bags", unit: "bag", priceMinor: 2550 });
    expect(result.rejected).toEqual([]);
  });

  it("parses a semicolon file with decimal commas (uk/ru/pl spreadsheet style)", () => {
    const csv = "Название;Категория;Цена;Единица\r\nГипс 25кг;Смеси;12,5;мешок\r\nГрунт;Жидкости;1800;банка\r\n";
    const result = parsePriceCsv(csv);
    expect(result.delimiter).toBe(";");
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({ id: "gips-25kg", name: "Гипс 25кг", priceMinor: 1250, unit: "мешок" });
    // Integer stays minor units even in a comma-decimal file.
    expect(result.rows[1]!.priceMinor).toBe(1800);
  });

  it("accepts a file without a header (positional id,name,category,price,unit)", () => {
    const result = parsePriceCsv("custom-item,Tools,999,pcs\r\n");
    expect(result.hadHeader).toBe(false);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.priceMinor).toBe(999);
  });

  it("rejects bad rows with the line number and reason", () => {
    const csv = [
      "name,category,price,unit",
      "Good item,Cat,1500,pcs",
      "No price,Cat,,pcs",
      "Bad price,Cat,abc,pcs",
      "Good item,Cat,1500,pcs",
    ].join("\r\n");
    const result = parsePriceCsv(csv);
    expect(result.rows).toHaveLength(1);
    expect(result.rejected).toEqual([
      { line: 3, reason: "TOO_FEW_COLUMNS", raw: "No price,Cat,,pcs" },
      { line: 4, reason: "BAD_PRICE", raw: "Bad price,Cat,abc,pcs" },
      { line: 5, reason: "DUPLICATE_IN_FILE", raw: "Good item,Cat,1500,pcs" },
    ]);
  });

  it("reports an empty file as zero rows and zero rejections", () => {
    for (const text of ["", "\r\n", "   "]) {
      const result = parsePriceCsv(text);
      expect(result.rows).toHaveLength(0);
      expect(result.rejected).toHaveLength(0);
      expect(result.hadHeader).toBe(false);
    }
  });

  it("reports a header-only file as zero rows", () => {
    const result = parsePriceCsv("id,name,category,price,unit\r\n");
    expect(result.rows).toHaveLength(0);
    expect(result.hadHeader).toBe(true);
  });

  it("escapes CSV cells containing the delimiter or quotes", () => {
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("a,b")).toBe('"a,b"');
    expect(csvEscape("plain")).toBe("plain");
  });
});

describe("price csv: apply and round-trip", () => {
  it("applies rows in replace mode and add mode", async () => {
    const csv = "id,name,category,price,unit\r\nitem-a,Item A,Cat,1000,pcs\r\n";
    const parsed = parsePriceCsv(csv);
    await applyPriceCsv(parsed, "replace");
    expect(await db.priceList.toArray()).toHaveLength(1);
    expect((await db.priceList.get("item-a"))?.priceMinor).toBe(1000);

    // Add mode updates the same id (rev bump): replace-apply set rev 1,
    // savePriceMinor bumped to 2, add-apply bumps to 3 — no duplicate row.
    await savePriceMinor("item-a", 2000);
    await applyPriceCsv(parsed, "add");
    const all = await db.priceList.toArray();
    expect(all).toHaveLength(1);
    expect(all[0]!.priceMinor).toBe(1000);
    expect(all[0]!.rev).toBe(3);
  });

  it("round-trips export → import without loss", async () => {
    // Seed the demo catalog + an imported item with a tricky name.
    for (const item of DEFAULT_PRICE_LIST) await savePriceMinor(item.id, item.priceMinor);
    const tricky = parsePriceCsv('name,category,price,unit\r\n"Quote ""top"" item, third",Tools,2550,bag\r\n');
    await applyPriceCsv(tricky, "add");

    const csv = await exportPriceCsv();
    const parsed = parsePriceCsv(csv);
    expect(parsed.rejected).toEqual([]);
    expect(parsed.rows).toHaveLength(DEFAULT_PRICE_LIST.length + 1);

    await applyPriceCsv(parsed, "replace");
    const stored = await db.priceList.toArray();
    expect(stored).toHaveLength(DEFAULT_PRICE_LIST.length + 1);
    // Every price survives byte-exact (integer minor units, no rounding).
    for (const item of DEFAULT_PRICE_LIST) {
      expect(stored.find((s) => s.id === item.id)?.priceMinor).toBe(item.priceMinor);
    }
    const restoredTricky = stored.find((s) => s.name === 'Quote "top" item, third');
    expect(restoredTricky?.priceMinor).toBe(2550);
    expect(restoredTricky?.category).toBe("Tools");
    expect(restoredTricky?.unit).toBe("bag");
  });
});
