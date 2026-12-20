# SmetaMaster — Build Spec

Sources: TZ_SmetaMaster.docx (rev 1.2, 2026-12-18) — the governing document,
supplementary TZ PDF v1.0, SmetaMaster_Dossier (REUSE_MATRIX.md,
TECHNICAL_ANALYSIS.md), donor sources (QuickQuote, BuildVision, EstimatorSuite,
OpenConstructionERP — selective use). Priority order per supplementary TZ §2:
main TZ first, then the dossier. Status: release 3 — ALL stages complete.
The MVP scope (core, UI, PDF, backup, offline PWA; regions US/UA/RU/PL +
tax engine + per-project regional snapshot per TZ rev 1.2 (§6.2, §11
stages 2/4, F-14, REG-DATA, DEC-07); QuickQuote transfer per §13.2
(DEC-07 — customer-owned code, rights confirmed); es/ru/pl locales +
Noto Sans PDF embedding; backup add-copies, LICENSE/THIRD_PARTY_NOTICES
in dist, full offline precache, ESLint, dependency updates; release
finalization with the acceptance table closed per APP_REVIEW.md) was
followed by the review-hardening release: data protection (persistent
storage request, backup reminder, optional AES-GCM backup encryption,
trash with 30-day retention), strict count validation and bigint money
display, one shared confirmation dialog, service-worker navigation
timeout with a versioned cache, strict CSP, an accessibility pass
(labels, aria-describedby errors, aria-live totals, focus management,
44px touch targets, AA contrast, axe-core audit), code split by domain
(workflow split into tax/params/estimate/edits/totals; calculator forms
extracted from RoomScreen), and release finalization: version 3 shown
in Settings, the full suite green. Release 4 (all four stages) added:
data-safety hardening (PBKDF2 600k backup encryption with password
confirmation and a strength indicator, HTML-only SW shell cache,
clock-skew-safe trash purge, verified backup reminder), the paint and
putty calculators (PA-T03-US), the per-project procurement list with
CSV export, room templates (Dexie v6) and price-list CSV
import/export — release finalization: version 4 shown in Settings,
the full suite green. Release 5 (all three stages) added the
Payhip-sales shape: demo mode as a build flag (stage 1, PR #21), the
install/about screens and tablet layout (stage 2, PR #22), and the
final stage: `npm run build:demo` (VITE_DEMO=1 → dist-demo/) and
`npm run build:full` (→ dist-full/), version «5» shown in Settings and
About through the existing package.json import, the README
"Builds & selling" section with the reviewer acceptance checklist, and
the shippable archives SmetaMaster-v5-demo.zip / SmetaMaster-v5-full.zip.
Release 7 shipped in four stages, each merged to `main` separately:
stage A — the first minute and blocking bugs (quick estimate, first-run
welcome, price-input fixes; PR #28); stage B — the new demo rules (the
calculation core is free, the paywall gates only paid actions; PR #29);
stage C — the look (dark navy + gold identity, living home background,
motion and splash; PR #30); stage D — PDF and release: stylized PDF
headers/footers in the app identity (app logo, navy + gold accents,
project name and date in the header; brand + date and page numbers in
the footer) drawn through the renderer's existing header/footer/color
extension points — src/core, the pdf-lib engine, the Noto Sans embedding
and the text-layer CMaps are untouched, and the pagination logic (the
vertical line flow and BOTTOM_LIMIT) is the same, verified by an
old-vs-new render comparison (same page counts, same drawn money strings
for 1/5/30/80 rooms). Version «7» shown in Settings through the existing
package.json import; SW cache names `smetamaster-cache-7-demo-<hash>` /
`smetamaster-cache-7-full-<hash>`; the shippable archives
SmetaMaster-v7-demo.zip / SmetaMaster-v7-full.zip.

### Release 7: PDF header/footer styling (decision)

The styling touches only the renderer's existing extension points: the
header block (navy title, app icon top right, gold rule under the
block), the footer (brand + document date on the left, the page label on
the right, over a gold hairline) and a slim running header inside the
top margin of continuation pages (project name + mark, above the content
area). The DEMO watermark mechanism (`maybeAddDemoWatermark`, applied
over the finished bytes) is unchanged.

### Release 5: SW cache of the two builds (decision)

Both builds may ship on ONE hosting domain under different paths, and
`sw.js` is served at every scope root — a worker of one build could
therefore register over the other and read from the wrong cache. The
cache name now carries the app version from package.json AND the build
variant AND the existing content hash of the precache list (vite.config.ts,
BUILD-VARIANT): `smetamaster-cache-5-demo-<hash>` /
`smetamaster-cache-5-full-<hash>`. The variant makes the separation
explicit and greppable in DevTools; the content hash keeps every update
replacing exactly one cache. `scripts/verify-precache.mjs` accepts the
dist directory (`npm run build:demo` / `build:full` pass dist-demo /
dist-full) and gates BOTH builds.

### Release 5: manifest (decision)

`public/manifest.webmanifest` is NOT mutated at build time — the demo and
the full build install as separate PWAs because each build lives at its
own hosting path/scope (and already uses a separate IndexedDB via
`dbName()` in src/demo.ts). The package version is «6» per the owner's bare-ordinal numbering rule —
release 6 is the renumbered former 5.1 (renumbering only, no content
changes);
the demo/full suffixes exist only in the archive FILE names.

The earlier build followed the then-locked "US only,
no tax" restriction; rev 1.2 supersedes it — acceptance (APP_REVIEW.md)
returned the build on exactly this point, and the core was kept.

## Locked decisions

| Decision | Value |
|---|---|
| Markets MVP (rev 1.2 §1, §6.2) | US — default region; UA, RU, PL fully supported from the first version: currencies USD/UAH/RUB/PLN, catalogs, units, taxes |
| Region registry (F-14, REG-DATA) | Versioned registry (`src/data/regions.ts`): region → currency, defaultUnitSystem, formatLocale (en-US/uk-UA/ru-RU/pl-PL), taxType, defaultTaxRatePct (or null), allowedTaxModes, defaultTaxModeOnEnable, catalogId, rateCheckedAt/rateSource. Region NEVER derives from the UI language (REG-T-US): a pl-PL or es-US UI stays region US; a new device always starts US |
| Project snapshot (DATA-02, REG-DATA) | The project copies region, currency, unit system, format locale and tax profile at creation (schema v3). A settings region change affects NEW projects only; saved projects keep their region/currency/units/tax — no conversion, no currency-symbol rewrite |
| Unit systems (F-14, N-01) | Imperial (ft/in/lb, US demo sizes) and metric (m/mm/kg, 0.90×2.10 m doors); the system rides on the project snapshot, conversions go through the exact factor table once |
| Tax engine (§6.2) | `src/core/tax.ts`: modes NONE (default) / EXCLUSIVE / INCLUSIVE; US SALES_TAX (NONE/EXCLUSIVE), UA/RU/PL VAT (all three modes). Rate set on the document by the user, confirmed before it applies; null rate ≠ explicit 0% ≠ NONE — an active mode without a rate makes the tax total incomplete. Tax computed after discounts over post-discount line bases; final = docNet + tax only for EXCLUSIVE, INCLUSIVE shows the tax "included". Localized tax name in UI and PDF. Proposed rates (UA 20%, RU 22% from 01.01.2026 [S09], PL 23%) are starting configurations, not tax liability; 20% RU is a test configuration only |
| Architecture | No server. Client-only offline PWA. No Next.js / Prisma / PostgreSQL / Docker / cloud sync |
| Stack | Vite + React 18 + TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) + Dexie 4 + Vitest |
| Computation units | SI core (m, m², m³, kg, L); imperial and metric input/output with exact rational factors (N-01) |
| Money | Integer minor units on `bigint` for every currency (all four MVP currencies have 2 minor digits); half-up rounding once per line; largest-remainder allocation; no binary float in money paths (§6) |
| Geometry | One function (`computeRoomGeometry`); calculators consume `wallNetM2` and never repeat deductions (GEO-03) |
| Licensing | AGPL OpenConstructionERP and unlicensed Building_Calculator: ideas only. MIT code (BuildVision, EstimatorSuite): port with copyright/notices and recorded changes. QuickQuote (DEC-07): customer-owned code, all rights confirmed by the customer — transfer allowed per §13.2 without license restrictions |

## Layout

```
src/core/       pure domain: rational, units, money, tax, geometry, calc (no React)
src/app/        React UI, formatting per regional snapshot, workflow bridge
src/data/       region registry, US defaults + metric defaults, Dexie schema (v6)
src/i18n/       typed en-US resources (I18N-01 subset; es/ru/pl arrive with their locales)
docs/           this spec + formula provenance journal
```

## Core contracts

- **rational.ts** — exact `bigint` rationals; `ExactQty {num, den}` wire form for
  values with no finite decimal representation (N-01). `toDecimalString` throws
  `REPEATING_DECIMAL` rather than inventing digits.
- **units.ts** — exact factor table (1 in = 0.0254 m, 1 ft = 0.3048 m,
  1 ft² = 0.09290304 m², 1 ft³ = 0.028316846592 m³, 1 lb = 0.45359237 kg,
  1 US gal = 3.785411784 L; no British gallon). Input validation: one decimal
  separator, no NaN/Infinity/plus/exponents/group separators; precision caps —
  3 decimals dimensions, 6 rates, 2 percents, money by ISO-4217 minor digits.
  Ranges per N-03 (room dims ≤ 1000 m, discrete ≤ 100000, prices ≤ 10¹⁴ minor).
- **money.ts** — `roundMinor` (M(x), half-up, x ≥ 0), `lineGrossMinor`,
  `allocateLargestRemainder` (parts always sum exactly; ties by lineId ASCII
  ascending), document uplift `MARKUP → M(S×p)` / `MARGIN → M(S/(1−p))−S`
  (margin < 100% enforced), document discount `min(base, …)` with clamp flag.
  Currency-agnostic: every amount is minor units of the project's currency;
  display formatting lives in `src/app/model/format.ts` (deterministic
  grouping/decimal separators per formatLocale — the "Intl or an equivalent"
  option of I18N-01).
- **tax.ts** — `applyTax` (§6.2): EXCLUSIVE `M(base × rate/100)`, INCLUSIVE
  `M(base × rate/(100+rate))`, NONE → 0; per-line decomposition by the same
  largest-remainder rules; null rate → null total (incomplete), never 0.
- **geometry.ts** — GEO-01…GEO-03: per-wall panorama, quick-entry door/window
  groups (US demo sizes 36×80 in / 48×36 in), per-wall raw areas,
  `wallNet = max(0, rawNet)`, warnings `OPENINGS_EXCEED_AREA`,
  `OPENING_EXCEEDS_WALL`, `NO_WALL_SURFACE`, `PANORAMIC_OPENING_IGNORED`,
  preliminary flag for unassigned openings with a panorama until confirmed.
- **calc.ts** — contract: validated input → exact quantities, `packs=ceil(Q/U)`,
  estimate group lines (MATERIALS/EQUIPMENT/LABOR/DELIVERY/LIFTING/OTHER),
  errors/warnings, trace steps for the "Why?" view. Plaster calculator
  (§5.1) with options: primer (`primerL = A×rate×layers`, packs up), beacons
  (per non-panoramic wall with rawWall > 0: `ceil(width/step)+1` lines ×
  `ceil(H/len)`, single ceil after the reserve; manual count for area-only
  input, otherwise `BEACONS_NOT_COMPUTED`), mesh (`A×(1+reserve)`, rolls only
  in the roll-sold mode), fixed delivery, lifting fixed or per purchased mix
  bag; fixed costs remain at A = 0 (N-04). N-04: null ≠ 0 — unknown price
  keeps the quantity, amount null, line incomplete, summary shows "known
  part" and the unevaluated count; zero area → zero line, no purchase.
- **tile.ts** — TI (§5.2): floor and walls independently. `coverageTarget =
  A × (1 + p(wastePct))`, `tilePieces = packs(coverageTarget, tileArea)`,
  `boxes = packs(coverageTarget, boxArea)`; glue, grout and labor are
  computed from the CLEAN area — the tile reserve never enlarges the
  installed area, adhesive, grout or work. Grout (TI-G) geometric mode:
  `f = 1 − a·b/((a+w)(b+w))`, `jointL = A×f×d` (1 m²×1 mm = 1 L),
  `kg = jointL × yieldKgPerL`; RATE mode `Q = A × rate`; both
  `target = Q × (1 + p(reserve))`, `packs(target, packSize)`; reserve default
  0%. Extras (holes, corners, complex cuts) are separate lines; zero count →
  no line. Areas always come from GEO-03 output; deductions are never
  repeated here.

### Grout — documented assumptions (TI-G)

No donor formula exists (dossier tile.md: «требует тестов»). The geometric
model is developed per TZ §5.2 and verified against the TZ example TI-T01
(w=3, d=8, yield=1.6, A=24 → jointL ≈ 1.905695 L, ≈ 3.049113 kg → 2×2 kg).
Assumptions, in force until a datasheet says otherwise:

1. The joint cross-section is a full rectangle of width w and depth d; edge
   chipping, bevels and spacer volume are not distributed separately. Real
   consumption can differ; the difference is explained in the UI.
2. `yieldKgPerL` (kg of purchased product per litre of filled joint) is a
   datasheet/trial value entered by the user — never derived from a bulk
   density or mortar density. A confirmed 1:1 mix keeps yield 1.
3. The grout area is the total CLEAN tiled area (tile reserve does not
   enlarge it); reserve default 0%.
4. Without the required parameters the grout line is explicitly incomplete
   (N-04) — no «universal density» is substituted.

- **paint.ts** — PA (§5.4) + optional putty stage (SH §5.7): the area is
  `wallNetM2 + ceilingM2` of the enabled surfaces from GEO-03 (deductions
  never re-derived, PA-T02 allows no «≤50% openings» cap). A coat rate is
  COVERAGE (`litres = A×coats/coverage`) or CONSUMPTION
  (`litres = A×coats×rate`) — stored with its unit, never both; the primer
  runs the same algorithm with its own inputs, one coat by default; reserve
  default 0 applies to the purchase litres only, never to the area or labor;
  `packs = packs(target, packL)`; labor = A × rate per finished cycle, and
  an unpriced operation produces no line (PA-T03-US totals $952.00 without
  a priming rate). Putty: `kg = A×layers×rate`, bags = `packs(target, bagKg)`;
  a full-layer datasheet rate is never multiplied by a thickness. Coats and
  layers are integers 0..30, 0 = coat off (TZ 1..30 extended for primer-only
  jobs). Zero area → zero line, no purchase (N-04).

## Tests (Vitest, 307 passing)

Stage 2 (QuickQuote transfer, §13.2):

- quote-document: donor USD checks preserved (minor units, allocation,
  INCLUSIVE, sections, mixed rates, composite); RUB references — FIN-T02
  (2,63 ₽ / 0,01 ₽ / 0,02 ₽), FIN-T04 (EXCLUSIVE 146,70 ₽, INCLUSIVE
  126,00 ₽); FIN-T01 markup/margin on the 11 500 ₽ base; lineId tie-break
  and input-order independence.
- quote-form: parseMoneyToMinor over all four format locales (N-01 — no
  group separators, no exponents, ISO-4217 precision caps), empty field
  ≠ 0, exact-rational quantities, calendar dates without UTC shift.
- logo-validate: magic-byte PNG/JPEG acceptance, SVG rejection, 1 MiB cap
  (§7.2) on Uint8Array.
- i18n: the transferred quote.*/save.*/doc.* en-US keys are present and
  non-empty; no server-concept strings.

Stage 1:

- GEO-T01…GEO-T05 verbatim from TZ §4.
- Plaster reference: 24 m² / 20 mm / 1.5 kg/(m²·mm) / 30 kg bags / 10% →
  720 kg, bagsBase 24, 792 kg, 27 bags; money 17550 + 20400; PL-T02-style
  33 kg → 36.3 kg → 2 bags (not 3).
- US-01 scenario: 12×10×8 ft room, 36×80 in doors, 48×36 in window →
  352/300/120 sq ft exact; mix 1200 lb → 1320 lb with reserve → 27×50 lb bags;
  $688.50 + $975.00 = $1663.50; +10% markup → $1829.85.
- Money: half-up exactness (no float noise), largest-remainder sum/tiebreak,
  uplift markup/margin (FIN-T01 numbers), discount clamp.
- Units: literal factor table, compound-rate conversion (repeating decimal
  stays an ExactQty), input rejection codes, N-03 ranges.

Stage 2:

- Tile references TI-T01 (24 m² → 77 pcs / 20 boxes / 96 kg glue / grout
  ≈3.049113 kg → 2 packs / 61000 total), TI-T02 (walls 36.42 → 30 boxes,
  101904 with holes), TI-T05-US (imperial: 138 pcs, 10 boxes, $1073),
  TI-T06-PL (39 pcs, 10 boxes, price-0 glue complete, 1640), TI-T03 edge
  cases (1.44/1.44 → 1 box; 1.440001 → 2; zero joint width is a line error
  while labor still computes).
- Plaster options: PL-T03 verbatim (primer 12.96 L → 3 packs, beacons
  4+5+5 = 14 pcs, mesh 47.52 m² → 5 rolls), delivery/lifting groups, area-
  only beacons warning, fixed costs at A = 0, thickness > 50 mm hint
  warning, negative values → errors not crashes.
- Donor regressions (layer A, `donor-regression.test.ts`, sources in the
  file header): EstimatorSuite tile default (230 tiles / 23 boxes / $690–
  $2300 / $800–$1600), EstimatorSuite drywall default (555 sq ft → 18
  sheets, 2/2/2), BuildVision paint imperial (316 → 632 sq ft → 2 gallons,
  $50/$100) and metric (44.35 → 128.7 → 13 L, primer 8 L).

## Future directions (recorded, not implemented)

`docs/future-calculators/` keeps the donor material for later releases:
electrical, plumbing and HVAC summaries of the EstimatorSuite data modules
(MIT) — structure, formulas to revisit, license and source paths. These do
not extend the MVP automatically (supplementary TZ §7).

## Out of scope at stage 2

Form UI for tile, persistence flows, PDF, backup, service worker, EL/PA/HV/PS
calculators.

## v2 stage 1 — regions, tax engine, project currency (DEV_FIXES 2, 3, 4, 7)

- **Region registry** — `src/data/regions.ts` (F-14 contract: region, currency,
  defaultUnitSystem, formatLocale, taxType, defaultTaxRatePct, allowedTaxModes,
  defaultTaxModeOnEnable, catalogId, rateCheckedAt, rateSource). Region and
  language are independent by construction — the registry lookup takes no
  locale parameter (REG-T-US).
- **Tax engine** — `src/core/tax.ts` + tax fields in `EstimateSummary`
  (taxType/taxMode/taxTotalMinor/taxIncluded/totalMinor). Tax UI on the project
  screen: mode limited by `allowedTaxModes`, editable rate with a confirmation
  dialog, prefill from the regional proposal, "incomplete" state when the rate
  is missing (§6.2).
- **Unit-aware records** — schema v3: the project snapshot carries the regional
  contract; room/opening records gain optional metric fields; work params are a
  discriminated union (`unitSystem: "imperial" | "metric"`) so a saved project
  always recomputes in its own system. Legacy US records need no data migration
  (imperial is the default reading; tax defaults backfilled by the v3 upgrade).
- **Multi-currency display** — `formatProjectMoney` renders minor units in the
  project's currency and formatLocale; PDF lines, totals and the tax row use
  the same snapshot.
- **Tests added**: tax.test.ts (FIN-T07-US 59.73/783.73; NONE vs 0% vs missing
  rate; INCLUSIVE REG-T-UA 1200→200, REG-T-PL 123→23; RU 20% test config),
  regions.test.ts (REG-T-US/UA/RU/PL registry scenarios, UA 20/RU 22/PL 23
  proposals), workflow-regions.test.ts (PL-T05-UA 3850→770→4620 UAH and
  TI-T06-PL 1640→377.20→2017.20 / 8%→1771.20 PLN through `estimateFromRecords`
  with metric rooms; FIN-T05 102 500 − 5% = 97 375 RUB over 3 rooms + delivery;
  FIN-T01…T03 RUB scenarios; project-snapshot persistence when the settings
  region changes). The 133 pre-existing tests are untouched and pass verbatim:
  GEO-T01…05, plaster 720/792/27, US-01.

## Stage 4 — PDF, share, backup, offline PWA (OD-2 finalization)

- **PDF (F-08, §9.2 OUT-01)** — `src/pdf/`. Generation is on-device only;
  US Letter (612×792 pt). Chosen: **pdf-lib** (MIT) on the standard base-14
  Helvetica faces — MVP content is en-US/ASCII, so no font binary ships and
  no network request is made; the embedded-cyrillic-font requirement returns
  with the non-English locales (DEV_FIXES 5). The pure builder
  (`estimatePdfData.ts`) maps screen structures (effective lines + core
  summary) to document data; the renderer only draws. Identity is enforced
  by test: serialized snapshot → PDF data → compared with the core summary.
  Groups (materials/equipment/labor/delivery/lifting/other), per-work and
  per-group totals, markup, discount, tax (localized name, "before tax" and
  included marking per §6.2), document total; money renders in the project's
  currency/locale snapshot; an unknown price renders as "—" (N-04), a manually
  fixed line carries "(edited)" (F-11), and unconfirmed warnings, core errors
  or unevaluated lines make the whole document a **Draft** with the marking on
  every page. Filename `smeta-YYYY-MM-DD-<short-id>.pdf`; empty profile fields
  are hidden.
- **Share (F-10)** — `src/app/share.ts`: Web Share API with files behind an
  injectable `FileSharer`; `canShare({files})` gates it, download is the
  fallback, `AbortError` ends the flow with no second action, any other
  error downloads. Buttons live on the result screen (room PDF) and the PDF
  screen (project PDF, with Print and Download).
- **Backup (F-14, §9.3)** — `src/data/backup.ts`: one JSON file
  (`schemaVersion: 1`, `exportedAt`, all five tables). Import rejects
  garbage (`INVALID_FORMAT`) and newer schemas (`SCHEMA_TOO_NEW`, "update
  the app first"), then replaces the database in one Dexie transaction —
  round-trip equality is tested over fake-indexeddb.
- **Offline PWA (§9.1)** — handwritten `public/sw.js` (no Workbox): app
  shell precache + runtime cache of hashed assets; navigations network-first
  with cache fallback. Updates never auto-apply: the SW skips waiting only
  on first install; afterwards a user notice ("An update is ready" /
  Reload) sends SKIP_WAITING and the app reloads once. Manifest with any +
  maskable icons (192/512, generated), standalone display. Settings shows
  "Ready for offline use" once a worker is active. pdf-lib is dynamically
  imported so it stays out of the first-load bundle (108 kB gzip main /
  179 kB gzip lazy render chunk — well under the 10 MiB offline budget).
- **License note** — pdf-lib is MIT; its notice is covered by the package
  metadata. No donor code was added at stage 4; the PDF block order follows
  the QuickQuote-derived layout recorded in FORMULA_PROVENANCE.md.

## v3 stage 1 — data safety (device-storage protection)

The app is device-only, so the browser's right to evict IndexedDB (Safari
after ~7 days of non-use, Chrome under storage pressure) is the release's
main risk. Four mechanisms address it:

- **Persistent storage** — `src/data/persist.ts`: `navigator.storage.persist()`
  is requested exactly once, at the first project save (`createProject`);
  the fact of the request is kept in the settings store (`storagePersistRequested`)
  so a denied request is never re-issued. Best-effort by contract: a missing
  or failing StorageManager degrades the reported status and never blocks a
  save. Settings gains a «Storage» block: persisted granted/denied plus the
  `navigator.storage.estimate()` usage/quota.
- **Backup reminder** — the UTC timestamp of the last successful export lives
  in the settings store (`lastBackupExportAt`). Settings shows "last export
  was N days ago"; the projects screen shows a quiet banner when there is no
  export yet or the last one is ≥ `BACKUP_REMINDER_DAYS` (14) days old.
- **Optional backup encryption** — `src/core/backup-crypto.ts`: with a
  password the export ships as a JSON envelope `AES-GCM-PBKDF2-v1`
  (PBKDF2-HMAC-SHA-256, 210 000 iterations, random 16-byte salt, 96-bit IV,
  AES-GCM 256). Without a password the export stays the historical plain
  JSON. Import recognizes both: an envelope is refused by `parseBackupJson`
  with the ENCRYPTED code and the UI asks for the password; a wrong password
  or damaged ciphertext fails authentication (WRONG_PASSWORD), structural
  damage is INVALID_ENVELOPE. The honest warning — a forgotten password
  makes the backup unrecoverable — is shown at export. Device-state settings
  keys (persist request, last export) never travel in a backup and survive a
  replace-import, so "request exactly once" holds across restores.
- **Trash** — schema v5: projects, rooms and works carry an optional
  non-indexed `deletedAt` (absent = alive; no upgrade pass needed). The
  projects and project screens delete softly (`trashProject`/`trashRoom`):
  one timestamp marks the whole cascade, so restore brings rooms and works
  back exactly. Deleted records are invisible everywhere (lists, loads,
  duplication, backups). The Trash screen (`#/trash`, linked from Settings)
  lists items, restores, deletes forever (hard cascade) and auto-purges on
  open; `purgeExpiredTrash` also runs at app start and removes items older
  than `TRASH_RETENTION_DAYS` (30). **Backup invariant (decision):** export
  does NOT include the trash — records with `deletedAt` are kept only on the
  device for restoration and are never shipped; the exported set stays
  referentially intact because a trash mark always covers the full cascade.
  A future opt-in "include trash" flag would need no format change.

Tests added (31, on top of the untouched 307): backup-crypto round-trip,
envelope shape, per-export salt/IV, iteration floor, wrong password, altered
and truncated files, damaged envelopes; the full export→encrypt→refuse→
decrypt→import flow plus plain-format and version-gate compatibility; trash
soft delete/restore of projects and rooms, cascade integrity, hiding from
lists and backups, duplication exclusion, 30-day auto-purge, hard delete;
the v4→v5 migration reading legacy records as alive; the one-time persist
request, denied/missing/failing StorageManager paths and the Settings
estimate; formatBytes.

## v4 stage 4 — procurement list, room templates, price CSV

- **Procurement list («список закупок»)** — `src/app/model/procurement.ts`
  (pure) + `src/app/screens/ProcurementScreen.tsx` (`#/project/<id>/purchases`,
  linked from the project screen next to PDF). Every work is re-estimated via
  the reload path (`estimateFromRecords`), so the list always agrees with the
  screens. Same material lines from different rooms merge into one row keyed
  by the price-list id (a stable label→id map mirrors the `priceOf` calls in
  workflow-estimate); purchase counts are the core's post-ceil pack counts —
  the sum of per-work ceiled packs is conservative and is NOT re-ceiled
  (several rooms each needing a fraction of a pack must buy one pack each).
  Amounts are exact `MinorUnit` sums; a row with any unknown price shows the
  amount dash and the total covers priced rows only (N-04). Lines without a
  pack basis (labor, delivery, extras, manual) never enter the list — it
  lists what to buy, not what to bill. **PDF decision:** the purchase list
  exports as a CSV download (`name,category,unit,quantity,packs,amount`),
  NOT as an estimate-PDF section — the PDF engine is untouched (zero
  invasion) and keeps its billing-document shape.
- **Room templates** — `src/data/templates.ts` over the new Dexie store
  `roomTemplates`. **Migration decision:** schema v6 — a NEW store is a store
  shape change, so a version bump is required (fields alone would not
  justify one); the v6 upgrade only creates the empty store and touches no
  existing record; app version and backup `schemaVersion` stay untouched.
  A template is a named set of works (calculator + params JSON + manual
  edits, identity stripped); «Save as template» on a room screen stores its
  saved works; «Apply» on the project screen builds a new room in one
  transaction with fresh UUIDs, `params.workUuid` remapped to the fresh work
  id (the repo contract keys a work by it), and a null `resultJson` — the
  template record is read but never mutated (purity pinned by test).
  **Trash decision:** templates do NOT go to the trash — projects/rooms are
  estimate records (soft delete keeps them restorable), a template is a
  reusable definition with no estimate data and deletes permanently through
  an explicit ConfirmDialog. Backups DO include templates (`data.roomTemplates`,
  optional field, round-trip tested; a pre-v4 file imports as an empty store).
- **Price CSV import/export** — `src/data/price-csv.ts`, UI on the price
  screen. Columns: id (optional), name, category, price, unit; headers are
  recognized latin/cyrillic, a headerless file reads the task's four columns
  positionally. Delimiter `,` or `;` detected by count (ties → first seen);
  a decimal price uses `.` or `,` (both present = ambiguous → rejected);
  **a pure integer is minor units** (the storage form export writes — this
  makes the round-trip byte-exact), a decimal is major units converted
  half-up to minor. Parsing is pure and reports every rejected line with its
  1-based line number and reason (missing name/price, unreadable price,
  duplicate in file); duplicates keep the first row. The preview shows
  accepted/rejected counts, the first rows and the reject list; the apply
  runs in ONE transaction in «replace» (clear, then put) or «add» (merge by
  id, rev bump) mode behind the shared ConfirmDialog — the §9.3 backup
  pattern. Export writes the lossless form for the whole list (imported rows
  included), so export→import is lossless (tested, including quoted names
  with commas and escaped quotes).

Tests added (26, on top of the untouched 406): procurement merge/pack-sum/
empty/N-04 rows; template save/apply/purity/delete and the backup round-trip
plus pre-v4 import; CSV primitives (delimiter detection, quoted cells,
integer-vs-decimal price, comma decimal, slug ids), per-line rejections,
empty and header-only files, replace/add apply and the export→import
round-trip.

## v5 stage 1 — demo mode (two builds from one codebase)

The Payhip distribution ships TWO builds from the SAME code: the demo
(`VITE_DEMO=1` at build time) and the full product (no flag — behavior is
exactly v4: no banner, no limits, no changes anywhere). One module owns
every demo constant: **`src/demo.ts`** — `DEMO_LIMITS = { maxProjects: 1,
maxRoomsPerProject: 2 }`, the two IndexedDB names, the flag reader
`isDemoMode()` and the purchase URL reader `buyUrl()`. It lives at `src/`
(not `src/app/`) because `src/data/db.ts` needs the database name without
inverting the data→app layering. All readers resolve the build environment
at call time, which is what makes the flag stubbable in tests.

**Locked decisions (v5 stage 1):**

- **Database names** — the Dexie name is build-parameterized in the
  constructor: `smetamaster-demo` vs `smetamaster`. No new Dexie version:
  demo and full share every migration and never mix data.
- **Missing `VITE_BUY_URL`** — the buy button is HIDDEN, never rendered as
  a dead link; the banner and the upsell dialog still state the price in
  text. The URL is never hardcoded anywhere in the code.
- **Disabled features UX** — controls are HIDDEN and replaced by one muted
  note («Not available in the demo version» / localized in the four
  locales) at the spot where the controls lived: backup export/import on
  Settings (password fields included — they only serve export), price CSV
  import/export on the price screen, purchase-list CSV on procurement.
  Hiding (not disabling) was chosen: a disabled button invites an attempt;
  a note explains without a dead end.
- **PDF watermark** — a layer over the finished bytes
  (`src/pdf/demo-watermark.ts`), applied by PdfScreen in the demo build
  only; `render.ts` knows nothing about the demo. A 96pt translucent
  (opacity 0.18) diagonal «DEMO» on every page in standard Helvetica-Bold;
  reading the estimate stays unimpaired. Download/print/share buttons are
  hidden in the demo.
- **Creation caps** — the second project and the third room (template
  application included — it creates a room) open the shared ConfirmDialog
  restyled as the upsell («This is the demo version. The full version — $5»
  + buy link, close button instead of confirm/cancel). Caps count alive
  records; trash records do not consume the quota.
- **Banner** — sticky at the top of the app shell flow (it occupies layout
  space, so nothing overlaps), never closable, `role="note"`, AA contrast.
- **Untouched invariants** — `src/core/` has zero diff; the 432 v4 tests
  are unmodified; the package version stays «4» until the final stage.

## v5 stage 2 — install, about, tablet layout

**Locked decisions (v5 stage 2):**

- **Manifest `categories`** — `["business", "productivity"]`. The app's
  purpose is professional estimate preparation for contractors (business
  documents, client-facing PDFs), not a generic utility; «utilities» would
  undersell the domain and hide the app from business-oriented store
  shelves. `id: "/"` pins the identity so a future start_url change never
  forks the installed app. `name`/`short_name` stay untouched.
- **apple-touch-icon** — generated from the existing `icon-512.png`
  (PIL LANCZOS resize to 180×180, flattened onto the manifest
  background color because iOS renders the tile as-is): 
  `public/icons/apple-touch-icon.png`, referenced with
  `sizes="180x180"` in index.html.
- **Install button** — the `beforeinstallprompt` event is captured once at
  boot (`src/app/install.ts`), held in a module variable (never on
  `window`), `preventDefault()`-ed so Chrome's own infobar does not fight
  the in-app button. `prompt()` runs on click; the browser-side promise is
  not stored. Without the event (iOS Safari always, desktop Safari/Firefox)
  the button is hidden and only the instructions show.
- **Platform instructions** — user-agent detection (`installPlatform`):
  iPhone/iPad (incl. iPadOS 13+ desktop-class UA with touch points) get the
  Safari share-sheet steps first, Android gets the Chrome menu steps first;
  the other platform is a collapsed block. Desktop shows both blocks.
- **About screen** — static, no data reads, no external requests: purpose,
  plain-text privacy policy («data does not leave the device»), explicit-
  export-only backup note, the engineering disclaimer, and the version from
  package.json (the same import the Settings screen uses).
- **Tablet layout (768/1024 px)** — the app stays a centered single column:
  the `.app` root is fluid (max-width + `margin: 0 auto`, no fixed widths),
  the global `box-sizing: border-box` reset keeps padding inside it, and a
  `min-width: 768px` media query only widens the column to 48rem. Verified
  by a static CSS audit (`src/app/tablet-layout.test.ts`: fluid root, no
  fixed width >768px anywhere, tablet query present) — jsdom performs no
  layout, so the visual pass is the author's manual `vite preview` check at
  both widths.
- **Untouched invariants** — `src/core/` has zero diff; all 457 v4/stage-1
  tests are unmodified; the package version stays «4» until the final stage.
