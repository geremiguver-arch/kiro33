/**
 * Tablet layout audit (v5 stage 2): jsdom performs no layout, so the
 * 768/1024 px check is a static CSS audit plus the author's manual
 * `vite preview` pass at both widths (documented in the PR report).
 *
 * The audit parses src/styles.css and asserts, for every root container
 * used by the main screens (`.app` — the single <main> root all screens
 * render):
 *  - it is fluid: width 100% or auto with max-width + auto centering;
 *  - no fixed width larger than the 768px breakpoint is set on it;
 *  - the tablet media query exists and only relaxes the same column.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CSS_PATH = join(new URL("../..", import.meta.url).pathname, "src", "styles.css");
const css = readFileSync(CSS_PATH, "utf8");

/** Extracts a top-level rule body by selector. */
function ruleBody(selector: string, media = ""): string | null {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = media
    ? new RegExp(`@media[^{]*${escaped.replace(/\\/g, "")}[^{]*\\{[\\s\\S]*?\\}`)
    : new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`);
  const match = css.match(pattern);
  return match ? (match[1] ?? match[0]) : null;
}

describe("tablet layout audit (768/1024 px)", () => {
  it("the .app root is fluid: max-width with auto centering, no fixed width", () => {
    const body = ruleBody(".app");
    expect(body).not.toBeNull();
    expect(body).toContain("max-width");
    expect(body).toContain("margin");
    expect(body).toContain("auto");
    // No fixed width on the root — only max-width constrains it.
    expect(body).not.toMatch(/(?<!max-)width:\s*\d/);
  });

  it("no fixed width above 768px anywhere in the stylesheet", () => {
    // Every width declaration with a px value must be ≤768px or a max-width.
    for (const match of css.matchAll(/(?<!max-)(?<!min-)width:\s*(\d+(?:\.\d+)?)px/g)) {
      expect(Number(match[1])).toBeLessThanOrEqual(768);
    }
  });

  it("the tablet media query keeps the centered column and widens it", () => {
    const tablet = css.match(/@media \(min-width: 768px\) \{[\s\S]*?\n\}/);
    expect(tablet).not.toBeNull();
    expect(tablet![0]).toContain(".app");
    expect(tablet![0]).toContain("max-width");
    // The base rule already centers; the tablet query only widens the column.
    expect(ruleBody(".app")).toContain("auto");
  });

  it("the global box-sizing reset keeps padding inside every container", () => {
    expect(css).toMatch(/\*\s*\{[^}]*box-sizing:\s*border-box/);
  });
});
