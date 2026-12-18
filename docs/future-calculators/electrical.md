# Future calculator: Electrical (EL)

Recorded so the donor material is not lost (supplementary TZ §7). This file is
an inventory only — nothing here extends the MVP automatically.

## Source

- Donor: **EstimatorSuite** (`estimatorsuite-construction-calculators`).
- File: `packages/calculators/src/data/electrical.ts` (332 lines).
- License: **MIT** — Copyright (c) 2026 EstimatorSuite. Code may be adapted
  with the copyright/notice retained and changes recorded in
  `docs/FORMULA_PROVENANCE.md`.

## What the donor contains

- `CalculatorState` / `EstimateLineItem` / `CostBreakdown` — input, line-item
  and breakdown shapes.
- `calcEquipment`, `calcMaterials`, `calcLabor`, `calculateBreakdown` —
  breakdown structure: `equipment + materials + labor + permits → subtotal →
  profit/markup → grandTotal`, plus `lineItems`.
- Catalog data: `equipmentPricing` (by equipment tier), `materialsByJobType`,
  `PERMIT_COSTS`, `DEFAULT_LABOR_HOURS`, `PROFIT_MARGINS` (10…40),
  `nationalAverages` (US regional multipliers).
- Job types and tiers via `JOB_TYPE_LABELS`, `TIER_LABELS`.

## What to take later

- The breakdown/line-item structure (EstimateLine already mirrors it in our
  `calc.ts` contract).
- The idea of separating equipment, materials, labor and permits into
  independent breakdown parts.

## What NOT to take

- US permit costs, national averages, default labor hours and demo equipment
  prices — these are demo data, not norms (supplementary TZ §5.6/§9); the TZ
  explicitly forbids transferring donor permits, tariffs and numeric
  thresholds.
- The EL calculator itself must work from explicitly entered master
  parameters (cable lengths by SKU, points, boxes, breakers, chase/conduit/
  trunking lengths, per-operation rates, cable reserve default 0% that never
  enlarges the chase or installation pay) — TZ §5.3.

## Tests to revisit

Donor has no test file for this module; the TZ reference scenarios EL-T01/EL-T02
(TZ §5.3) are the acceptance tests for a future implementation.
