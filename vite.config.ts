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
  const distDir = resolve(import.meta.dirname, "dist");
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
        if (existsSync(source)) copyFileSync(source, join(distDir, name));
      }

      // public/ files are copied to dist/ outside the bundle map.
      const publicPaths = listFiles(publicDir)
        .map((file) => `/${relative(publicDir, file).split("\\").join("/")}`)
        .filter((path) => path !== "/sw.js");
      const precache = [...new Set(["/", "/index.html", "/manifest.webmanifest", ...assetPaths, ...publicPaths])].sort();

      const swPath = join(distDir, "sw.js");
      const sw = readFileSync(swPath, "utf8");
      // CACHE-VER: the cache version is a hash over the precache list AND
      // the contents of every precached file in dist/ — any content change
      // (hashed chunks, index.html, manifest) produces a new cache name, and
      // activate deletes the previous cache, so caches never accumulate
      // between updates.
      const hash = createHash("sha256");
      for (const path of precache) {
        hash.update(path);
        const file = path === "/" ? join(distDir, "index.html") : join(distDir, path);
        hash.update(readFileSync(file));
      }
      const cacheVersion = hash.digest("hex").slice(0, 12);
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
