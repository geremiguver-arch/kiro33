# SmetaMaster

Offline-first PWA for preliminary construction estimates (US market MVP):
measure rooms, calculate plastering and tiling, hand the client an
estimate PDF — with no server, no accounts and no cloud sync. All data
stays on the device (IndexedDB via Dexie).

MVP scope: US profile (USD, imperial units, en-US), no tax engine.

## Run

```bash
npm install
npm run dev      # Vite dev server on http://localhost:5173
```

## Build & test

```bash
npm test         # Vitest suite (core + workflow + persistence + PDF + backup)
npm run build    # tsc --noEmit + production build into dist/
npm run preview  # serve dist/ — the PWA install/offline behavior needs this
```

Offline check: open the preview, load the page once, then switch the
browser to offline and reload — the app comes back from the service-worker
cache; Settings shows "Ready for offline use".

## Architecture

```
src/core/       pure domain: rational (ExactQty, bigint), units (exact factor
                table), money (integer minor units), geometry (GEO-01…03),
                calc + tile calculators — no React, no storage, no network
src/app/        React UI: hash router, screens, workflow bridge (the single
                place records become core calls), snapshot serialization (F-12)
src/pdf/        on-device estimate PDF: pure data builder (identity-tested
                against the core summary) + pdf-lib renderer (lazy-loaded)
src/data/       Dexie schema and repositories; JSON backup export/import (§9.3)
src/i18n/       typed en-US resources; UI and PDF share one label map
public/         manifest.webmanifest, handwritten service worker, icons
docs/           SPEC.md (locked decisions) and FORMULA_PROVENANCE.md (formula journal)
```

Data flows one way: screens render `estimateFromRecords`/snapshot output;
manual edits (F-11) transform core lines and totals flow through the core
summarizer. The PDF never recomputes when a saved snapshot exists — it
renders the same structures the screen showed, so numbers cannot drift.

## PWA / offline (§9.1, §9.2)

- `public/sw.js` precaches the app shell and runtime-caches hashed assets;
  navigations go network-first with a cache fallback.
- Updates wait for the user: a notice ("An update is ready" / Reload)
  appears when a new worker is installed; it applies on confirmation.
- Install to home screen via the browser's Install / Add to Home Screen.
- Estimate output: preview + Print + Download + Web Share API with a
  download fallback; a user cancel never triggers a second action.

## Backup (§9.3)

Settings → Backup: one JSON file with every project, room, work,
price-list and settings record plus `schemaVersion`. Import validates the
version (a file from a newer schema is rejected with a clear message) and
replaces the database in one transaction after confirmation.

## Key decisions

See [docs/SPEC.md](docs/SPEC.md) for the locked decisions (MVP market,
no tax engine, money and rounding rules) and
[docs/FORMULA_PROVENANCE.md](docs/FORMULA_PROVENANCE.md) for where every
formula came from and what was changed. PDF rendering uses pdf-lib (MIT);
content is en-US/ASCII on the standard base-14 fonts, so no font binary
ships and no network request is made during generation.
