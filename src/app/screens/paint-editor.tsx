/**
 * Paint calculator form (PA, TZ §5.4) with the optional putty stage (SH
 * §5.7), imperial and metric variants, extracted from RoomScreen like the
 * plaster/tile editors. Pure parameter editor: it only patches the draft.
 */

import { t } from "../../i18n";
import type { WorkParams, PriceMap } from "../model/workflow";
import { InlinePriceField, dollarToMinor, minorToDollar, LAYERS_MAX } from "./work-form-shared";
import { NumField, CountField, Toggle } from "../components";

export function PaintEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "PA" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  return params.unitSystem === "metric" ? (
    <MetricPaintEditor params={params} onParams={onParams} prices={prices} onPrice={onPrice} />
  ) : (
    <ImperialPaintEditor params={params} onParams={onParams} prices={prices} onPrice={onPrice} />
  );
}

/** Walls/ceiling surface toggles shared by both unit systems. */
function SurfaceToggles({
  params,
  onParams,
}: {
  params: WorkParams & { kind: "PA" };
  onParams: (p: WorkParams) => void;
}) {
  return (
    <div className="field-grid">
      <Toggle label={t("work.paintWalls")} checked={params.wallsEnabled} onChange={(wallsEnabled) => onParams({ ...params, wallsEnabled })} />
      <Toggle label={t("work.paintCeiling")} checked={params.ceilingEnabled} onChange={(ceilingEnabled) => onParams({ ...params, ceilingEnabled })} />
    </div>
  );
}

function ImperialPaintEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "PA"; unitSystem: "imperial" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  const patch = (p: Partial<typeof params>): void => onParams({ ...params, ...p });
  return (
    <div>
      <SurfaceToggles params={params} onParams={onParams} />

      <h3>{t("work.paintPaint")}</h3>
      <div className="field-grid">
        <InlinePriceField
          label={t("price.inline")}
          priceMinor={prices.get("paint-pack") ?? null}
          onPrice={(minor) => onPrice("paint-pack", minor)}
        />
        <CountField label={t("work.paintCoats")} value={params.paintCoats} min={0} max={LAYERS_MAX} onValue={(paintCoats) => patch({ paintCoats: paintCoats ?? 0 })} />
        <label className="field">
          <span className="field-label">{t("work.paintRateMode")}</span>
          <select value={params.paintRateMode} onChange={(e) => patch({ paintRateMode: e.target.value === "CONSUMPTION" ? "CONSUMPTION" : "COVERAGE" })}>
            <option value="COVERAGE">{t("work.rateCoverage")}</option>
            <option value="CONSUMPTION">{t("work.rateConsumption")}</option>
          </select>
        </label>
        {params.paintRateMode === "COVERAGE" ? (
          <NumField label={t("work.paintCoverageFt2PerGal")} value={params.paintCoverageFt2PerGal} onChange={(v) => patch({ paintCoverageFt2PerGal: v })} />
        ) : (
          <NumField label={t("work.paintGalPer100Ft2")} value={params.paintGalPer100Ft2} onChange={(v) => patch({ paintGalPer100Ft2: v })} />
        )}
        <NumField label={t("work.paintPackGal")} value={params.paintPackGal} onChange={(v) => patch({ paintPackGal: v })} />
        <NumField label={t("work.reservePct")} value={params.paintReservePct} onChange={(v) => patch({ paintReservePct: v })} maxDecimals={2} />
        <NumField
          label={t("work.paintLaborSqft")}
          value={params.paintLaborRatePerSqftMinor === null ? "" : minorToDollar(params.paintLaborRatePerSqftMinor)}
          onChange={(v) => patch({ paintLaborRatePerSqftMinor: dollarToMinor(v) })}
          maxDecimals={2}
        />
      </div>

      <h3>{t("work.primer")}</h3>
      <Toggle label={t("work.primer")} checked={params.primerEnabled} onChange={(primerEnabled) => patch({ primerEnabled })} />
      {params.primerEnabled && (
        <div className="field-grid">
          <NumField label={t("work.primerRate")} value={params.primerGalPer100Ft2} onChange={(v) => patch({ primerGalPer100Ft2: v })} />
          <CountField label={t("work.primerLayers")} value={params.primerLayers} min={0} max={LAYERS_MAX} onValue={(primerLayers) => patch({ primerLayers: primerLayers ?? 1 })} />
          <NumField label={t("work.primerPackGal")} value={params.primerPackGal} onChange={(v) => patch({ primerPackGal: v })} />
          <NumField label={t("work.primerReservePct")} value={params.primerReservePct} onChange={(v) => patch({ primerReservePct: v })} maxDecimals={2} />
          <NumField
            label={t("work.primingLaborSqft")}
            value={params.primerLaborRatePerSqftMinor === null ? "" : minorToDollar(params.primerLaborRatePerSqftMinor)}
            onChange={(v) => patch({ primerLaborRatePerSqftMinor: dollarToMinor(v) })}
            maxDecimals={2}
          />
        </div>
      )}

      <h3>{t("work.putty")}</h3>
      <Toggle label={t("work.putty")} checked={params.puttyEnabled} onChange={(puttyEnabled) => patch({ puttyEnabled })} />
      {params.puttyEnabled && (
        <div className="field-grid">
          <NumField label={t("work.puttyRateLbPerFt2")} value={params.puttyRateLbPerFt2} onChange={(v) => patch({ puttyRateLbPerFt2: v })} />
          <CountField label={t("work.puttyLayers")} value={params.puttyLayers} min={0} max={LAYERS_MAX} onValue={(puttyLayers) => patch({ puttyLayers: puttyLayers ?? 1 })} />
          <NumField label={t("work.puttyBagLb")} value={params.puttyBagLb} onChange={(v) => patch({ puttyBagLb: v })} />
          <NumField label={t("work.reservePct")} value={params.puttyReservePct} onChange={(v) => patch({ puttyReservePct: v })} maxDecimals={2} />
          <NumField
            label={t("work.puttyingLaborSqft")}
            value={params.puttyLaborRatePerSqftMinor === null ? "" : minorToDollar(params.puttyLaborRatePerSqftMinor)}
            onChange={(v) => patch({ puttyLaborRatePerSqftMinor: dollarToMinor(v) })}
            maxDecimals={2}
          />
        </div>
      )}

      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}

function MetricPaintEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "PA"; unitSystem: "metric" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  const patch = (p: Partial<typeof params>): void => onParams({ ...params, ...p });
  return (
    <div>
      <SurfaceToggles params={params} onParams={onParams} />

      <h3>{t("work.paintPaint")}</h3>
      <div className="field-grid">
        <InlinePriceField
          label={t("price.inline")}
          priceMinor={prices.get("paint-pack") ?? null}
          onPrice={(minor) => onPrice("paint-pack", minor)}
        />
        <CountField label={t("work.paintCoats")} value={params.paintCoats} min={0} max={LAYERS_MAX} onValue={(paintCoats) => patch({ paintCoats: paintCoats ?? 0 })} />
        <label className="field">
          <span className="field-label">{t("work.paintRateMode")}</span>
          <select value={params.paintRateMode} onChange={(e) => patch({ paintRateMode: e.target.value === "CONSUMPTION" ? "CONSUMPTION" : "COVERAGE" })}>
            <option value="COVERAGE">{t("work.rateCoverage")}</option>
            <option value="CONSUMPTION">{t("work.rateConsumption")}</option>
          </select>
        </label>
        {params.paintRateMode === "COVERAGE" ? (
          <NumField label={t("work.paintCoverageM2PerL")} value={params.paintCoverageM2PerL} onChange={(v) => patch({ paintCoverageM2PerL: v })} />
        ) : (
          <NumField label={t("work.paintLPerM2")} value={params.paintLPerM2} onChange={(v) => patch({ paintLPerM2: v })} />
        )}
        <NumField label={t("work.paintPackL")} value={params.paintPackL} onChange={(v) => patch({ paintPackL: v })} />
        <NumField label={t("work.reservePct")} value={params.paintReservePct} onChange={(v) => patch({ paintReservePct: v })} maxDecimals={2} />
        <NumField
          label={t("work.paintLaborM2")}
          value={params.paintLaborRatePerM2Minor === null ? "" : minorToDollar(params.paintLaborRatePerM2Minor)}
          onChange={(v) => patch({ paintLaborRatePerM2Minor: dollarToMinor(v) })}
          maxDecimals={2}
        />
      </div>

      <h3>{t("work.primer")}</h3>
      <Toggle label={t("work.primer")} checked={params.primerEnabled} onChange={(primerEnabled) => patch({ primerEnabled })} />
      {params.primerEnabled && (
        <div className="field-grid">
          <NumField label={t("work.primerRateL")} value={params.primerLPerM2} onChange={(v) => patch({ primerLPerM2: v })} />
          <CountField label={t("work.primerLayers")} value={params.primerLayers} min={0} max={LAYERS_MAX} onValue={(primerLayers) => patch({ primerLayers: primerLayers ?? 1 })} />
          <NumField label={t("work.primerPackL")} value={params.primerPackL} onChange={(v) => patch({ primerPackL: v })} />
          <NumField label={t("work.primerReservePct")} value={params.primerReservePct} onChange={(v) => patch({ primerReservePct: v })} maxDecimals={2} />
          <NumField
            label={t("work.primingLaborM2")}
            value={params.primerLaborRatePerM2Minor === null ? "" : minorToDollar(params.primerLaborRatePerM2Minor)}
            onChange={(v) => patch({ primerLaborRatePerM2Minor: dollarToMinor(v) })}
            maxDecimals={2}
          />
        </div>
      )}

      <h3>{t("work.putty")}</h3>
      <Toggle label={t("work.putty")} checked={params.puttyEnabled} onChange={(puttyEnabled) => patch({ puttyEnabled })} />
      {params.puttyEnabled && (
        <div className="field-grid">
          <NumField label={t("work.puttyRateKgPerM2")} value={params.puttyRateKgPerM2} onChange={(v) => patch({ puttyRateKgPerM2: v })} />
          <CountField label={t("work.puttyLayers")} value={params.puttyLayers} min={0} max={LAYERS_MAX} onValue={(puttyLayers) => patch({ puttyLayers: puttyLayers ?? 1 })} />
          <NumField label={t("work.puttyBagKg")} value={params.puttyBagKg} onChange={(v) => patch({ puttyBagKg: v })} />
          <NumField label={t("work.reservePct")} value={params.puttyReservePct} onChange={(v) => patch({ puttyReservePct: v })} maxDecimals={2} />
          <NumField
            label={t("work.puttyingLaborM2")}
            value={params.puttyLaborRatePerM2Minor === null ? "" : minorToDollar(params.puttyLaborRatePerM2Minor)}
            onChange={(v) => patch({ puttyLaborRatePerM2Minor: dollarToMinor(v) })}
            maxDecimals={2}
          />
        </div>
      )}

      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}
