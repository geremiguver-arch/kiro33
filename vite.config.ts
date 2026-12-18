import react from "@vitejs/plugin-react";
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
      writeFileSync(
        swPath,
        sw.replace(
          "// __PRECACHE_INJECT__",
          `self.__PRECACHE_ASSETS__ = ${JSON.stringify(precache)};`,
        ),
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), precacheServiceWorker()],
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    environment: "node",
  },
});
