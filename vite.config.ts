import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
// Vite 7: the test block comes from vitest/config, not vite.
import { defineConfig, type Plugin } from "vitest/config";

/**
 * OFF-01: after the build, dist/sw.js gets the full precache list injected —
 * every emitted chunk/asset from the Vite build manifest (including the
 * lazily loaded PDF render chunk and fonts) plus every public/ file (icons,
 * manifest, the font license). The SW precaches exactly this list on install
 * and reports completion to the app, which gates "Ready for offline use".
 */
function precacheServiceWorker(): Plugin {
  // BUILD-VARIANT: the output dir follows the CLI (--outDir dist-demo /
  // dist-full / default dist) so each build stamps its own sw.js.
  let outDir = resolve(import.meta.dirname, "dist");
  const publicDir = resolve(import.meta.dirname, "public");
  const assetPaths: string[] = [];

  function listFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = join(dir, entry.name);
      return entry.isDirectory() ? listFiles(full) : [full];
    });
  }

  return {
    name: "precache-service-worker",
    apply: "build",
    configResolved(config) {
      outDir = resolve(import.meta.dirname, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        assetPaths.push(`/${file.fileName}`);
      }
    },
    closeBundle() {
      // License hygiene: LICENSE and THIRD_PARTY_NOTICES.md ship in dist/.
      const rootDir = resolve(import.meta.dirname);
      for (const name of ["LICENSE", "THIRD_PARTY_NOTICES.md"]) {
        const source = join(rootDir, name);
        if (existsSync(source)) copyFileSync(source, join(outDir, name));
      }

      // public/ files are copied to dist/ outside the bundle map.
      const publicPaths = listFiles(publicDir)
        .map((file) => `/${relative(publicDir, file).split("\\").join("/")}`)
        .filter((path) => path !== "/sw.js");
      const precache = [...new Set(["/", "/index.html", "/manifest.webmanifest", ...assetPaths, ...publicPaths])].sort();

      const swPath = join(outDir, "sw.js");
      const sw = readFileSync(swPath, "utf8");
      // CACHE-VER: the cache version is a hash over the precache list AND
      // the contents of every precached file in dist/ — any content change
      // (hashed chunks, index.html, manifest) produces a new cache name, and
      // activate deletes the previous cache, so caches never accumulate
      // between updates.
      // BUILD-VARIANT: the version is prefixed with the app version from
      // package.json and the build variant ("demo" when VITE_DEMO=1, else
      // "full"), so the demo and the full build never share a cache name —
      // REQUIRED when both builds ship on ONE hosting domain under different
      // paths (sw.js sits at every scope root): without the variant in the
      // name the two workers could fight over one cache
      // (smetamaster-5.1-demo-<hash> / smetamaster-5.1-full-<hash>).
      const appVersion: unknown = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8")).version;
      if (typeof appVersion !== "string" || appVersion === "") {
        throw new Error("precache-service-worker: package.json has no string version");
      }
      const variant = process.env.VITE_DEMO === "1" ? "demo" : "full";
      const hash = createHash("sha256");
      hash.update(`${appVersion}\n${variant}\n`);
      for (const path of precache) {
        hash.update(path);
        const file = path === "/" ? join(outDir, "index.html") : join(outDir, path);
        hash.update(readFileSync(file));
      }
      const cacheVersion = `${appVersion}-${variant}-${hash.digest("hex").slice(0, 12)}`;
      writeFileSync(
        swPath,
        sw.replace(
          "// __PRECACHE_INJECT__",
          `self.__CACHE_VERSION__ = ${JSON.stringify(cacheVersion)};\nself.__PRECACHE_ASSETS__ = ${JSON.stringify(precache)};`,
        ),
      );
    },
  };
}

/**
 * CSP-DEV: in dev only, widen the meta CSP — @vitejs/plugin-react injects an
 * inline refresh preamble and the dev client talks over ws:. The prod build
 * emits only external module scripts, so the strict meta ships as written.
 */
function cspDevRelax(): Plugin {
  return {
    name: "csp-dev-relax",
    apply: "serve",
    transformIndexHtml(html) {
      return html.replace(
        /(Content-Security-Policy"\s+content=")([^"]*)(")/,
        (_m, prefix: string, _content: string, suffix: string) =>
          `${prefix}default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' ws:; frame-src 'self' blob:; object-src 'none'; base-uri 'self'${suffix}`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheServiceWorker(), cspDevRelax()],
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    environment: "node",
  },
});
