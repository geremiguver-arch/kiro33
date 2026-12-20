/**
 * v7 stage C acceptance: the navy+gold identity ships everywhere it must —
 * the manifest launch colors, the generated icon/splash set on disk with
 * the right pixel sizes, the index.html launch links, the consolidated
 * bottom-nav routes, and the motion primitives' honest static fallback
 * (no rAF/matchMedia → final state immediately, as in node/jsdom tests).
 */

// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { parseRoute } from "./router";
import { CountUp, ProgressRing } from "./motion";
import { greetingKey } from "./screens/HomeScreen";
import { IconPlaster, IconTile, IconPaint, IconPutty, IconRooms, IconPdf, IconHome, IconEstimates, IconTools, IconSettings } from "./icons";
import { formatMinor } from "./model/workflow";

const REPO = process.cwd(); // vitest runs from the repo root
const PUBLIC = join(REPO, "public");

function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(PUBLIC, path), "utf8")) as Record<string, unknown>;
}

/** PNG IHDR: width/height are big-endian uint32 at offsets 16/20. */
function pngSize(path: string): { width: number; height: number } {
  const buf = readFileSync(join(PUBLIC, path));
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

describe("stage C: manifest and launch identity", () => {
  it("the manifest launches navy (background and theme)", () => {
    const manifest = readJson("manifest.webmanifest");
    expect(manifest.background_color).toBe("#101b2e");
    expect(manifest.theme_color).toBe("#101b2e");
  });

  it("every manifest icon exists on disk at its declared size", () => {
    const manifest = readJson("manifest.webmanifest");
    const icons = manifest.icons as { src: string; sizes: string }[];
    expect(icons.length).toBeGreaterThanOrEqual(4);
    for (const icon of icons) {
      const path = icon.src.replace(/^\//, "");
      const [w, h] = icon.sizes.split("x").map(Number);
      expect(pngSize(path), icon.src).toEqual({ width: w, height: h });
    }
  });

  it("the icon set carries the maskable and apple-touch variants", () => {
    expect(pngSize("icons/icon-maskable-512.png")).toEqual({ width: 512, height: 512 });
    expect(pngSize("icons/icon-maskable-192.png")).toEqual({ width: 192, height: 192 });
    expect(pngSize("icons/apple-touch-icon.png")).toEqual({ width: 180, height: 180 });
  });

  it("index.html launches in the same style: navy theme, favicon, splash screens", () => {
    const html = readFileSync(join(REPO, "index.html"), "utf8");
    expect(html).toContain('<meta name="theme-color" content="#101b2e" />');
    expect(html).toContain('href="/icons/favicon-48.png"');
    expect(pngSize("icons/favicon-48.png")).toEqual({ width: 48, height: 48 });
    // Two apple-touch-startup-image links, both splash files present.
    const startup = html.match(/rel="apple-touch-startup-image"/g) ?? [];
    expect(startup.length).toBe(2);
    expect(pngSize("icons/splash-1170x2532.png")).toEqual({ width: 1170, height: 2532 });
    expect(pngSize("icons/splash-1290x2796.png")).toEqual({ width: 1290, height: 2796 });
  });
});

describe("stage C: navigation routes", () => {
  it("the four bottom-nav tabs parse: home, estimates, tools, settings", () => {
    expect(parseRoute("#/")).toEqual({ name: "home" });
    expect(parseRoute("#/estimates")).toEqual({ name: "estimates" });
    expect(parseRoute("#/tools")).toEqual({ name: "tools" });
    expect(parseRoute("#/settings")).toEqual({ name: "settings" });
  });

  it("the pre-existing routes still parse unchanged", () => {
    expect(parseRoute("#/prices")).toEqual({ name: "prices" });
    expect(parseRoute("#/trash")).toEqual({ name: "trash" });
    expect(parseRoute("#/project/p1/room/r1/result")).toEqual({ name: "result", projectId: "p1", roomId: "r1" });
  });
});

describe("stage C: icon family consistency", () => {
  it("every icon is a decorative 24px-grid svg with the shared 1.8 stroke", () => {
    const icons = [IconPlaster, IconTile, IconPaint, IconPutty, IconRooms, IconPdf, IconHome, IconEstimates, IconTools, IconSettings];
    for (const Icon of icons) {
      const { container } = render(<Icon />);
      const svg = container.querySelector("svg");
      expect(svg).not.toBeNull();
      expect(svg!.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(svg!.getAttribute("stroke-width")).toBe("1.8");
      expect(svg!.getAttribute("stroke")).toBe("currentColor");
      expect(svg!.getAttribute("aria-hidden")).toBe("true");
      cleanup();
    }
  });
});

describe("stage C: motion degrades to the final state", () => {
  it("CountUp renders the exact final amount when motion cannot run (jsdom)", () => {
    const { container } = render(<CountUp minor={12345n} />);
    expect(container.textContent).toBe(formatMinor(12345n));
  });

  it("ProgressRing sits at its target fill when motion cannot run (jsdom)", () => {
    const { container } = render(<ProgressRing ratio={0.75} size={60} />);
    const fill = container.querySelector<SVGCircleElement>(".progress-ring-fill")!;
    const r = Number(fill.getAttribute("r"));
    const circumference = 2 * Math.PI * r;
    expect(Number(fill.getAttribute("stroke-dashoffset"))).toBeCloseTo(circumference * 0.25, 6);
  });
});

describe("stage C: home greeting follows the clock", () => {
  it("morning / afternoon / evening / night buckets", () => {
    expect(greetingKey(new Date(2026, 11, 20, 6, 0))).toBe("home.greetingMorning");
    expect(greetingKey(new Date(2026, 11, 20, 13, 0))).toBe("home.greetingAfternoon");
    expect(greetingKey(new Date(2026, 11, 20, 20, 0))).toBe("home.greetingEvening");
    expect(greetingKey(new Date(2026, 11, 20, 23, 30))).toBe("home.greetingNight");
  });
});
