/**
 * i18n completeness for the QuickQuote transfer (§13.2): the en-US base
 * carries the full set of quote.* / save.* / doc.* keys; the donor's
 * English literals are the source of the wording. The es/ru/pl dictionaries
 * arrive with their locales (I18N-01) — this test pins the en base so a
 * later locale cannot silently miss a transferred key.
 */

import { describe, expect, it } from "vitest";
import { enUS, type MessageKey } from "./en-US";

const QUOTE_KEYS = Object.keys(enUS).filter(
  (k) => k.startsWith("quote.") || k.startsWith("save.") || k.startsWith("doc."),
);

describe("QuickQuote transferred strings (§13.2)", () => {
  it("the en-US base carries the transferred quote/save/doc keys", () => {
    expect(QUOTE_KEYS.length).toBeGreaterThanOrEqual(55);
  });

  it("every transferred key holds a non-empty English string", () => {
    for (const key of QUOTE_KEYS) {
      expect(enUS[key as MessageKey], key).not.toBe("");
    }
  });

  it("the document keeps the donor Estimate title (§9.2)", () => {
    expect(enUS["doc.typeEstimate"]).toBe("Estimate");
  });

  it("no server-concept strings leaked in (§1: no plans, no share links, no auth)", () => {
    for (const key of QUOTE_KEYS) {
      expect(key.startsWith("quote.share") || key.startsWith("quote.limit"), key).toBe(false);
    }
  });
});
