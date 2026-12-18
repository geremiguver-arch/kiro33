/**
 * Stage 2: window.confirm is banned in src/ — every confirmation goes through
 * the shared ConfirmDialog component (src/app/components.tsx). The scanner
 * walks every non-test source file and flags window.confirm(...) and bare
 * confirm(...) calls; the ESLint no-restricted-syntax rule enforces the same
 * thing at lint time — this test pins it independently of the linter.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC_ROOT = join(new URL("..", import.meta.url).pathname);

function collectSources(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === "dist") continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectSources(full));
    else if (/\.(tsx?)$/.test(entry) && !/\.(test|spec)\./.test(entry)) out.push(full);
  }
  return out;
}

describe("no window.confirm in src (stage 2: unified confirm dialog)", () => {
  it("no source file calls window.confirm or bare confirm", () => {
    const offenders: string[] = [];
    for (const file of collectSources(SRC_ROOT)) {
      const source = readFileSync(file, "utf8");
      if (/window\s*\.\s*confirm\s*\(/.test(source) || /(?<![.\w])confirm\s*\(/.test(source)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
