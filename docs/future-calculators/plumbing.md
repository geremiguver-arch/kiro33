# Future calculator: Plumbing (PS)

Recorded so the donor material is not lost (supplementary TZ §7). This file is
an inventory only — nothing here extends the MVP automatically.

## Source

- Donor: **EstimatorSuite** (`estimatorsuite-construction-calculators`).
- File: `packages/calculators/src/data/plumbing.ts` (354 lines).
- License: **MIT** — Copyright (c) 2026 EstimatorSuite. Code may be adapted
  with the copyright/notice retained and changes recorded in
  `docs/FORMULA_PROVENANCE.md`.

## What the donor contains

- `CalculatorState` / `EstimateLineItem` / `CostBreakdown` — the same
  breakdown shape as electrical: equipment + materials + labor (+ permits) →
  subtotal → profit/markup → grandTotal.
- `calcEquipment`, `calcMaterials`, `calcLabor`, `calculateBreakdown`.
- Catalog data: `equipmentPricing` (by tier), `materialsByJobType`,
  `PERMIT_COSTS`, `EMERGENCY_SURCHARGE = 150`, `DEFAULT_LABOR_HOURS`,
  `PROFIT_MARGINS`, `nationalAverages`.

## What to take later

- The measured-vs-passport separation idea: quantities the master enters
  (pipe lengths by group, fittings counts) versus catalog reference data.
- The per-job-type material list structure as a starting recipe shape.

## What NOT to take

- US permit costs, emergency surcharge, national averages, demo prices —
  demo data, not norms.
- No fitting-count guessing from a single pipe length, no diameter guessing —
  supplementary TZ §5.6 forbids inventing fittings or diameters; consumables
  and pack sizes go into recipes and the price list.

## Tests to revisit

Donor has no test file for this module. TZ §5.6 formulas (pipe purchase
`Q = Σ lengths × (1 + p(reserve))`, `packs(pipeNeeded, segmentM)`,
`fitPacks = packs(fittingsCount, piecesPerPack)`, measured-length labor) are
the specification; write tests from them when PS is scheduled.
