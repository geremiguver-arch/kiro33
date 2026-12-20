/**
 * I18N-T02 (stage 3, DEV_FIXES п.1): no hardcoded user-facing strings in
 * src/app/**. The scanner walks every non-test source file, strips comments
 * without touching string contents, and flags literals that look like UI
 * copy (whitespace plus a run of words). Reasonable exceptions per the task:
 * technical JSX attribute values (CSS classes, aria/role/type/test
 * attributes), developer-facing Error messages, and punctuation-only
 * literals. Template literals with interpolation are skipped — user data
 * flows through them, not UI copy.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const APP_ROOT = join(new URL("..", import.meta.url).pathname, "app");

function collectSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectSources(full));
    else if (/\.(tsx?)$/.test(entry) && !/\.(test|spec)\./.test(entry)) out.push(full);
  }
  return out;
}

/** Removes line comments and block comments while respecting string literals. */
function stripComments(source: string): string {
  let out = "";
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let inTemplate = false;
  let inLineComment = false;
  let inBlockComment = false;
  while (i < source.length) {
    const ch = source[i]!;
    const next = source[i + 1] ?? "";
    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        out += ch;
      }
      i += 1;
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        i += 2;
      } else i += 1;
      continue;
    }
    if (inSingle || inDouble || inTemplate) {
      out += ch;
      if (ch === "\\") {
        out += next;
        i += 2;
        continue;
      }
      if (inSingle && ch === "'") inSingle = false;
      else if (inDouble && ch === '"') inDouble = false;
      else if (inTemplate && ch === "`") inTemplate = false;
      i += 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === "`") inTemplate = true;
    out += ch;
    i += 1;
  }
  return out;
}

/** Attribute names whose literal values are technical, never user copy. */
const TECH_ATTR = /(?:className|aria-[a-zA-Z]+|role|type|accept|inputMode|href|id|key|viewBox|preserveAspectRatio|d|fill|stroke)\s*=\s*$/;
/** Contexts whose literals are developer-facing, not UI copy. */
const ERROR_CONTEXT = /(?:new\s+)?(?:Error|TypeError|RangeError|DOMException)\(\s*$/;
/** API-call arguments that are technical selectors, never user copy. */
const API_CONTEXT = /matchMedia\(\s*$/;
/** Trace/formula step fields: symbolic calculation provenance, not UI chrome. */
const TRACE_FIELD = /(?:detail|op)\s*:\s*$/;

function findViolations(source: string): string[] {
  const clean = stripComments(source);
  const violations: string[] = [];
  for (const quote of ['"', "'"]) {
    const pattern = quote === '"' ? /"((?:[^"\\\n]|\\.)*)"/g : /'((?:[^'\\\n]|\\.)*)'/g;
    for (const match of clean.matchAll(pattern)) {
      const text = match[1]!;
      if (!/\s/.test(text)) continue; // single tokens: CSS classes, route names, comparisons
      if (!/[A-Za-zА-Яа-яЁёÀ-ɏ]{3,}/u.test(text)) continue; // symbols/punctuation only
      const before = clean.slice(Math.max(0, match.index - 60), match.index).trimEnd();
      if (TECH_ATTR.test(before)) continue;
      if (ERROR_CONTEXT.test(before)) continue;
      if (API_CONTEXT.test(before)) continue;
      if (TRACE_FIELD.test(before)) continue;
      violations.push(text);
    }
  }
  return violations;
}

describe("I18N-T02: no hardcoded user-facing strings in src/app/**", () => {
  it("every UI-copy-looking literal goes through t()", () => {
    const offenders: { file: string; text: string }[] = [];
    for (const file of collectSources(APP_ROOT)) {
      for (const text of findViolations(readFileSync(file, "utf8"))) {
        offenders.push({ file: file.replace(APP_ROOT + "/", ""), text });
      }
    }
    expect(offenders, JSON.stringify(offenders, null, 2)).toEqual([]);
  });
});
