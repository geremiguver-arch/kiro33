/**
 * OFF-01 verification: after `vite build`, check that dist/sw.js carries the
 * injected precache list and that it exactly covers dist/ — every built file
 * (including the lazily loaded PDF render-*.js chunk and fonts) is precached,
 * every precache path exists on disk. Exits non-zero on any gap.
 *
 * Run as part of `npm run build`; also usable standalone:
 *   node scripts/verify-precache.mjs
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";

// Optional argument: which dist to verify. Defaults to dist/ (the plain
// `npm run build`); `build:demo`/`build:full` pass dist-demo / dist-full so
// BOTH builds get the precache gate.
const distDir = resolve(import.meta.dirname, "..", process.argv[2] ?? "dist");

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });
}

const swSource = readFileSync(join(distDir, "sw.js"), "utf8");

const match = swSource.match(/self\.__PRECACHE_ASSETS__ = (\[.*?\]);/s);
if (!match) {
  console.error("verify-precache: dist/sw.js has no injected precache list — did the build run the precache-service-worker plugin?");
  process.exit(1);
}
const precache = JSON.parse(match[1]);

const distFiles = listFiles(distDir)
  .map((file) => `/${relative(distDir, file).split("\\").join("/")}`)
  // Not precached by design: the worker itself, and the license copies that
  // ship in dist/ but are not app assets.
  .filter((path) => !["/sw.js", "/LICENSE", "/THIRD_PARTY_NOTICES.md"].includes(path));

const missingOnDisk = precache.filter((path) => {
  if (path === "/") return !existsSync(join(distDir, "index.html"));
  return !existsSync(join(distDir, path));
});
const notPrecached = distFiles.filter((path) => !precache.includes(path));

const pdfChunkPrecached = precache.some((path) => /\/assets\/render-[\w-]+\.js$/.test(path));

console.log(`verify-precache: ${precache.length} paths precached, ${distFiles.length} dist files checked`);

if (missingOnDisk.length > 0) {
  console.error("verify-precache: precache paths that do not exist in dist/:", missingOnDisk);
  process.exit(1);
}
if (notPrecached.length > 0) {
  console.error("verify-precache: dist files missing from the precache list:", notPrecached);
  process.exit(1);
}
if (!pdfChunkPrecached) {
  console.error("verify-precache: the lazy PDF render-*.js chunk is not precached (OFF-01)");
  process.exit(1);
}
console.log("verify-precache: OK — full precache covers dist/, PDF render chunk included");
