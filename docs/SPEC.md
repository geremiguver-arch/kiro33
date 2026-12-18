# SmetaMaster — Build Spec, Stage 1

Sources: TZ_SmetaMaster.docx (rev 1.2, 2026-12-18), supplementary TZ PDF v1.0,
SmetaMaster_Dossier (REUSE_MATRIX.md, TECHNICAL_ANALYSIS.md), donor sources
(QuickQuote, BuildVision, EstimatorSuite, OpenConstructionERP — selective use).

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
  (§5.1). N-04: null ≠ 0 — unknown price keeps the quantity, amount null,
  line incomplete, summary shows "known part" and the unevaluated count;
  zero area → zero line, no purchase.

## Tests (Vitest, 52 passing)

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

## Out of scope at stage 1

Form UI, persistence flows, PDF, backup, service worker, tile calculator,
plaster options (primer/beacons/mesh per §5.1 options), tax engine, other
locales. Dexie schema is declared for later stages.
