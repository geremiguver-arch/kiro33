# Future calculator: HVAC (HV)

Recorded so the donor material is not lost (supplementary TZ §7). This file is
an inventory only — nothing here extends the MVP automatically.

## Source

- Donor: **EstimatorSuite** (`estimatorsuite-construction-calculators`).
- File: `packages/calculators/src/data/hvac.ts` (315 lines). Related donor
  modules in the same repository worth revisiting with it: `ductwork.ts`,
  `furnace-size.ts`, `heat-pump.ts`, `spray-foam-insulation.ts`.
- License: **MIT** — Copyright (c) 2026 EstimatorSuite. Code may be adapted
  with the copyright/notice retained and changes recorded in
  `docs/FORMULA_PROVENANCE.md`.

## What the donor contains

- `CalculatorState` / `EstimateLineItem` / `CostBreakdown` — the shared
  breakdown shape (equipment + materials → subtotal → profit → grandTotal).
- `suggestTonnage(sqFt)` — a rough cooling-capacity suggestion by area;
  `TONNAGE_OPTIONS`, `SYSTEM_LABELS`.
- `calcEquipmentCost`, `calcMaterials`, `calculateBreakdown`.
- Catalog data: `equipmentPricing` by system type, `materialsBySystem`,
  `OPTIONAL_ITEMS`, `DEFAULT_LABOR_HOURS`, `PROFIT_MARGINS`,
  `nationalAverages`.

## What to take later

- The optional-items idea (user-selected extras priced individually).
- The line-item/breakdown shape (same as electrical/plumbing).

## What NOT to take

- `suggestTonnage` as a norm: the TZ (§5.5) forbids guessing diameters or
  capacity automatically; passport checks come from user-supplied documents
  with warnings, never an automatic compliance verdict. A future HV
  calculator uses measured route lengths, explicit allowances, per-diameter
  lines and user-entered passport limits — not area-based tonnage guessing.
- US national averages, default labor hours and demo equipment prices — demo
  data, not norms.

## Tests to revisit

Donor has no test file for this module. TZ §5.5 (HV) defines the required
behavior: copper per diameter `Q = (L + allowanceM) × (1 + p(reserve))` with
two pipes as two lines, insulation per diameter, inter-block cable, drainage,
passes by group, warning states («not verified», «requires installer check»).
Write tests from the TZ when HV is scheduled.
