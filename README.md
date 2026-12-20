# SmetaMaster

Offline-first PWA for preliminary construction estimates:
measure rooms, calculate plastering and tiling, hand the client an
estimate PDF — with no server, no accounts and no cloud sync. All data
stays on the device (IndexedDB via Dexie).

## Release 7 (stages A–D)

Release 7 shipped in four stages, each merged to `main` separately:

- **Stage A — the first minute and blocking bugs** (PR #28): quick
  estimate from the home screen, first-run welcome, price-input fixes.
- **Stage B — new demo rules** (PR #29): the calculation core is free —
  calculations, rooms and works work without payment; the paywall gates
  only paid actions (PDF export/share/print, backup, price CSV,
  procurement, templates, extra projects/rooms), each through one
  upsell dialog with the Payhip link.
- **Stage C — the look** (PR #30): dark navy + gold identity, living
  home background, motion and splash, bottom navigation.
- **Stage D — PDF and release** (this PR): stylized PDF headers/footers
  in the app identity (logo, navy + gold accents, project name and date
  in the header; brand + date and page numbers in the footer) without
  changing any number or the pagination logic; version «7» shown in
  Settings; the shippable archives SmetaMaster-v7-demo.zip and
  SmetaMaster-v7-full.zip.

Scope (release 4): regions US/UA/RU/PL with their currencies
(USD/UAH/RUB/PLN), unit systems and tax models (US sales tax, VAT for
UA/RU/PL); UI languages en-US/es/ru/pl, independent of the project
region; localized on-device PDF with the embedded Noto Sans font;
backup export/import with add-copies mode, optional AES-GCM encryption
(PBKDF2 600k iterations, password confirmation at export) and preview;
data protection (persistent storage request, trash with 30-day
retention and clock-skew-safe purge, backup reminder); paint and putty
calculators (PA-T03-US); a per-project procurement list with CSV
export; reusable room templates; price-list CSV import/export; full
offline precache with a versioned cache and hardened service worker
under a strict CSP. Version 4 is shown in Settings.

## Run

```bash
npm install
npm run dev      # Vite dev server on http://localhost:5173
```

## Build & test

```bash
npm test         # Vitest suite (core + workflow + persistence + PDF + backup)
npm run lint     # ESLint over src/, public/ and scripts/ (react-hooks, fetch restriction)
npm run build    # tsc --noEmit + production build into dist/ + precache verification
npm run build:demo  # VITE_DEMO=1 build into dist-demo/ + precache verification
npm run build:full  # full build (no flag) into dist-full/ + precache verification
npm run check    # lint + build + test — the full gate before a push
npm run preview  # serve dist/ — the PWA install/offline behavior needs this
```

Offline check: open the preview, load the page once, then switch the
browser to offline and reload — the app comes back from the service-worker
cache; Settings shows "Ready for offline use".

## Builds & selling (release 6)

Release 6 is the fix release formerly numbered 5.1: the owner returned to
bare ordinal numbers, so the number is now «6» — the renumbering changes
the number only, no content changes. Three fixes shipped after release 5:

1. **Demo PDF watermark on the room-result screen** — the room-result
   PDF path (and every other PDF path) goes through the single
   `maybeAddDemoWatermark` gate, so a demo build can no longer produce
   an unmarked PDF; the demo ResultScreen hides the PDF buttons with an
   explanation instead.
2. **Demo duplication under the limit** — duplicating a project in the
   demo build is now gated by the same demo limits as creating one, so
   duplication can no longer sneak past the project cap as a «New»
   project.
3. **Stabilized a flaky test** — the backup-encryption test no longer
   depends on timing-sensitive crypto output.

Two shippable builds still come from ONE codebase, selected at build
time by `src/demo.ts`:

| | `npm run build:demo` | `npm run build:full` |
|---|---|---|
| Flag | `VITE_DEMO=1` | none |
| Output | `dist-demo/` | `dist-full/` |
| Project limit | 1 project | unlimited |
| Rooms per project | 2 | unlimited |
| PDF pages | "DEMO" watermark on every page | none |
| Backup export/import | disabled | available (§9.3) |
| Price CSV import/export | disabled | available |
| Procurement list | disabled | available |
| Buy banner with the price | shown (links to `VITE_BUY_URL`) | never shown |
| IndexedDB | `smetamaster-demo` | `smetamaster` |

The version number is a bare «7» in both builds (the owner numbering rule:
ordinal integers, no suffixes in the NUMBER). The demo/full distinction
lives only in the archive names and the build variant of the service-worker
cache (see below). Set `VITE_BUY_URL` to the Payhip page when building the
demo — the buy button links there; unset it HIDES the button (never a dead
link), while the banner still states the price in text:

```bash
VITE_BUY_URL="https://payhip.com/…" npm run build:demo
```

Static hosting: any host serving files over HTTPS works — upload the
CONTENTS of `dist-demo/` (or `dist-full/`) to the site root. Both builds
can share ONE domain under different paths (e.g. `/` for the demo,
`/full/` for the full app) because the service-worker cache name carries
the build variant:

- `smetamaster-cache-7-demo-<hash>` (demo build),
- `smetamaster-cache-7-full-<hash>` (full build),

so a worker of one build can never pick up the other build's bundle — the
decision and its reasoning are recorded in `docs/SPEC.md` (release 5).
Install identity is separate because each build lives at its own scope.

### Reviewer acceptance checklist

```bash
npm ci && npm run check && npm run build:demo && npm run build:full
```

1. `npm run check` is green (tsc strict + ESLint + the full test suite +
   the plain build with precache verification).
2. Both variant builds are green, `verify-precache` passes on each
   (16 paths precached per build at release 5).
3. Demo limits reproduce: create 2 projects — the second is refused; add a
   3rd room — refused; every PDF page carries the "DEMO" watermark; backup
   export/import, price CSV import/export and the procurement list are
   absent; the buy banner with the price is visible.
4. The full build has none of the above restrictions and no banner.
5. `sw.js` in `dist-demo/` says `__CACHE_VERSION__ = "7-demo-…"`, in
   `dist-full/` — `"7-full-…"`.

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
src/i18n/       typed en-US base + es/ru/pl dictionaries (compiler-enforced
                completeness); UI and PDF share one label map
public/         manifest.webmanifest, handwritten service worker, icons
docs/           SPEC.md (locked decisions) and FORMULA_PROVENANCE.md (formula journal)
```

Data flows one way: screens render `estimateFromRecords`/snapshot output;
manual edits (F-11) transform core lines and totals flow through the core
summarizer. The PDF never recomputes when a saved snapshot exists — it
renders the same structures the screen showed, so numbers cannot drift.

## PWA / offline (§9.1, §9.2)

- `public/sw.js` precaches the app shell AND the full build output on
  install: every hashed asset from the Vite build manifest (including the
  lazily loaded PDF render chunk), icons and fonts. The build injects the
  list into `dist/sw.js` and `scripts/verify-precache.mjs` (part of
  `npm run build`) fails the build if anything in `dist/` is missed.
- "Ready for offline use" appears only after the worker reports that the
  WHOLE precache list was cached successfully (OFF-01).
- Updates wait for the user: a notice ("An update is ready" / Reload)
  appears when a new worker is installed; it applies on confirmation.
- Install to home screen via the browser's Install / Add to Home Screen.
- Estimate output: preview + Print + Download + Web Share API with a
  download fallback; a user cancel never triggers a second action.

## Backup (§9.3)

Settings → Backup: one JSON file with every project, room, work,
price-list and settings record plus `schemaVersion` and the database
schema revision (`dbRev`). Import parses and previews the file first
(projects/rooms/works counts and a referential-integrity check), then
offers two explicit actions:

- **Import as copies** — every project, room and work is added under a
  NEW id with all references remapped; prices and settings stay.
- **Replace everything** — the database is replaced in one transaction
  after a confirmation that suggests exporting a backup of the current
  data first.

The file is plain JSON — personal data in it is not encrypted (the UI
warns about this). Files above the 25 MB import limit, files written by
a newer app schema (`schemaVersion`/`dbRev`), and files with broken
internal references are rejected with clear messages.

## Key decisions

See [docs/SPEC.md](docs/SPEC.md) for the locked decisions (regions and
tax models, money and rounding rules) and
[docs/FORMULA_PROVENANCE.md](docs/FORMULA_PROVENANCE.md) for where every
formula came from and what was changed. PDF rendering uses pdf-lib (MIT)
with the embedded Noto Sans font (SIL OFL 1.1) so ru/pl/es text renders
with a searchable text layer.

## License

SmetaMaster is proprietary — see [LICENSE](LICENSE). Third-party
components (npm runtime dependencies, donors' MIT formulas, the Noto
Sans font) are covered by [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md);
both files ship in every `dist/` build.
