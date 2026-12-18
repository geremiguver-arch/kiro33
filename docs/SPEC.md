# SmetaMaster — Build Spec

Sources: TZ_SmetaMaster.docx (rev 1.2, 2026-12-18), supplementary TZ PDF v1.0,
SmetaMaster_Dossier (REUSE_MATRIX.md, TECHNICAL_ANALYSIS.md), donor sources
(QuickQuote, BuildVision, EstimatorSuite, OpenConstructionERP — selective use).
Status: stages 1–4 complete — the MVP (core, UI, PDF, backup, offline PWA).

## Locked decisions

| Decision | Value |
|---|---|
| Market MVP | US only: USD, imperial units, en-US |
| Tax engine | **None.** No VAT/sales-tax code in the core. Totals = materials + equipment + labor + delivery + lifting + other ± markup/discount. Sales tax can only be added later as an explicit engine or a manual line |
| Architecture | No server. Client-only offline PWA. No Next.js / Prisma / PostgreSQL / Docker / cloud sync |
| Stack | Vite + React 18 + TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) + Dexie 4 (schema only at stage 1) + Vitest |
| Computation units | SI core (m, m², m³, kg, L); imperial input/output with exact rational factors (N-01) |
| Money | Integer minor units (cents) on `bigint`; half-up rounding once per line; no binary float in money paths (§6) |
| Geometry | One function (`computeRoomGeometry`); calculators consume `wallNetM2` and never repeat deductions (GEO-03) |
| Licensing | AGPL OpenConstructionERP and unlicensed Building_Calculator: ideas only. MIT code (BuildVision, EstimatorSuite): port with copyright/notices and recorded changes. QuickQuote: license not stated in the dossier — minimal adaptation with provenance record |

## Layout

```
src/core/       pure domain: rational, units, money, geometry, calc (no React)
src/app/        React UI (stage-1 demo surface)
src/data/       US defaults, Dexie schema (declared, not yet wired)
src/i18n/       typed en-US resources (I18N-01 subset)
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

## Tests (Vitest, 96 passing)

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

Form UI for tile, persistence flows, PDF, backup, service worker, tax
engine, other locales, EL/PA/HV/PS calculators. Dexie schema stays declared.

## Stage 4 — PDF, share, backup, offline PWA (OD-2 finalization)

- **PDF (F-08, §9.2 OUT-01)** — `src/pdf/`. Generation is on-device only;
  US Letter (612×792 pt). Chosen: **pdf-lib** (MIT) on the standard base-14
  Helvetica faces — MVP content is en-US/ASCII, so no font binary ships and
  no network request is made; the TZ's embedded-cyrillic-font requirement
  returns with the non-English locales (R1+). The pure builder
  (`estimatePdfData.ts`) maps screen structures (effective lines + core
  summary) to document data; the renderer only draws. Identity is enforced
  by test: serialized snapshot → PDF data → compared with the core summary.
  Groups (materials/equipment/labor/delivery/lifting/other), per-work and
  per-group totals, markup, discount, document total; an unknown price
  renders as "—" (N-04), a manually fixed line carries "(edited)" (F-11),
  and unconfirmed warnings, core errors or unevaluated lines make the whole
  document a **Draft** with the marking on every page. Filename
  `smeta-YYYY-MM-DD-<short-id>.pdf`; empty profile fields are hidden.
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
