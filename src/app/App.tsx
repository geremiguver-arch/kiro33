import { div, fromDecimalString, fromInt, mul } from "../core/rational";
import { computeRoomGeometry } from "../core/geometry";
import { calculatePlaster, summarizeEstimate, areaDisplay2 } from "../core/calc";
import { lengthToM, RAT_FACTORS } from "../core/units";
import { usBagKg, usDoorHeightM, usDoorWidthM, usWindowHeightM, usWindowWidthM } from "../data/defaults";
import { t } from "../i18n/en-US";

/**
 * Stage-1 demo surface: the US-01 room (12 × 10 × 8 ft) with US demo
 * openings, plastered with a 50 lb demo recipe. Pure render over the core —
 * the form UI, persistence and PDF arrive at later stages.
 */

const room = {
  lengthM: lengthToM(fromInt(12n), "ft").si,
  widthM: lengthToM(fromInt(10n), "ft").si,
  heightM: lengthToM(fromInt(8n), "ft").si,
};

export function App() {
  const geometry = computeRoomGeometry({
    lengthM: room.lengthM,
    widthM: room.widthM,
    heightM: room.heightM,
    openingGroups: [
      {
        id: "doors-demo",
        kind: "door",
        count: 2,
        widthM: usDoorWidthM(),
        heightM: usDoorHeightM(),
        wallId: "L2",
      },
      {
        id: "window-demo",
        kind: "window",
        count: 1,
        widthM: usWindowWidthM(),
        heightM: usWindowHeightM(),
        wallId: "W1",
      },
    ],
  });

  const plaster = calculatePlaster({
    areaM2: geometry.wallNetM2,
    layerMm: fromDecimalString("12.7"), // 0.5 in, exact via 1 in = 25.4 mm path
    layerCount: 1,
    // Demo US norm 8 lb/(sq ft·in), converted exactly to kg/(m²·mm).
    qKgPerM2PerMm: div(
      mul(fromInt(8n), RAT_FACTORS.lbToKg),
      div(mul(RAT_FACTORS.ft2ToM2, fromInt(254n)), fromInt(10n)), // per sq ft per 25.4 mm
    ),
    bagKg: usBagKg(),
    bagPriceMinor: fromInt(2550n), // $25.50 demo
    reservePct: fromInt(10n),
    // $3.25/sq ft demo rate, converted exactly to cents per m².
    laborRatePerM2Minor: div(fromInt(325n), RAT_FACTORS.ft2ToM2),
    laborCoef: fromInt(1n),
  });

  const summary = summarizeEstimate(plaster.lines, {
    uplift: { mode: "NONE", percent: fromInt(0n) },
    discount: { mode: "NONE", value: fromInt(0n) },
  });

  const materials = summary.groups.find((g) => g.groupId === "MATERIALS");
  const labor = summary.groups.find((g) => g.groupId === "LABOR");

  return (
    <main className="app">
      <h1>{t("app.title")}</h1>
      <p>{t("app.subtitle")}</p>

      <section aria-labelledby="demo-room">
        <h2 id="demo-room">{t("demo.room.title")}</h2>
        <dl>
          <dt>{t("geo.wallGross")}</dt>
          <dd>{areaDisplay2(geometry.wallGrossM2)} {t("unit.m2")}</dd>
          <dt>{t("geo.wallNet")}</dt>
          <dd>{areaDisplay2(geometry.wallNetM2)} {t("unit.m2")}</dd>
          <dt>{t("geo.floor")}</dt>
          <dd>{areaDisplay2(geometry.floorM2)} {t("unit.m2")}</dd>
        </dl>

        <h3>{t("estimate.total")}</h3>
        <ul>
          <li>
            {t("estimate.materials")}: {materials ? formatMinor(materials.totalMinor) : "—"}
            {materials && materials.unpricedLines > 0 ? ` · ${t("estimate.unevaluated", { count: materials.unpricedLines })}` : ""}
          </li>
          <li>
            {t("estimate.labor")}: {labor ? formatMinor(labor.totalMinor) : "—"}
          </li>
        </ul>
        {plaster.warnings.map((w) => (
          <p key={w.code} className="warning">{w.message}</p>
        ))}
        {geometry.warnings.map((w) => (
          <p key={`${w.code}-${w.subject}`} className="warning">{w.message}</p>
        ))}
      </section>
    </main>
  );
}

function formatMinor(value: bigint | undefined): string {
  if (value === undefined) return "—";
  const negative = value < 0n;
  const abs = negative ? -value : value;
  const dollars = abs / 100n;
  const cents = abs % 100n;
  return `${negative ? "-" : ""}$${dollars}.${cents.toString().padStart(2, "0")}`;
}
