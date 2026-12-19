/**
 * Tile calculator form (F-04): floor/walls surfaces, grout and extras,
 * imperial and metric variants, extracted from RoomScreen. Pure parameter
 * editors: they only patch the params draft.
 */

import { t } from "../../i18n";
import { LIMITS } from "../../core/units";
import { NumField, CountField, Toggle } from "../components";
import type { WorkParams, PriceMap } from "../model/workflow";
import { InlinePriceField, dollarToMinor, minorToDollar, LAYERS_MAX } from "./work-form-shared";

export function TileEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "TI" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  return params.unitSystem === "metric" ? (
    <MetricTileEditor params={params} onParams={onParams} prices={prices} onPrice={onPrice} />
  ) : (
    <ImperialTileEditor params={params} onParams={onParams} prices={prices} onPrice={onPrice} />
  );
}

function ImperialTileEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "TI"; unitSystem: "imperial" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  const surfaceEditor = (key: "floor" | "walls", title: string, boxPriceId: "tile-floor-box" | "tile-wall-box") => {
    const s = params[key];
    const patch = (patch2: Partial<typeof s>) => onParams({ ...params, [key]: { ...s, ...patch2 } });
    return (
      <div>
        <h3>{title}</h3>
        <Toggle label={title} checked={s.enabled} onChange={(enabled) => patch({ enabled })} />
        {s.enabled && (
          <div className="field-grid">
            <InlinePriceField
              label={t("price.inline")}
              priceMinor={prices.get(boxPriceId) ?? null}
              onPrice={(minor) => onPrice(boxPriceId, minor)}
            />
            <NumField label={t("work.boxAreaFt2")} value={s.boxAreaFt2} onChange={(v) => patch({ boxAreaFt2: v })} />
            <NumField label={t("work.sideIn")} value={s.sideIn} onChange={(v) => patch({ sideIn: v })} />
            <NumField label={t("work.wastePct")} value={s.wastePct} onChange={(v) => patch({ wastePct: v })} maxDecimals={2} />
            <NumField label={t("work.laborRate")} value={s.laborRatePerSqftMinor === null ? "" : minorToDollar(s.laborRatePerSqftMinor)} onChange={(v) => patch({ laborRatePerSqftMinor: dollarToMinor(v) })} maxDecimals={2} />
          </div>
        )}
        {s.enabled && (
          <div>
            <Toggle label={t("work.glue")} checked={s.glueEnabled} onChange={(glueEnabled) => patch({ glueEnabled })} />
            {s.glueEnabled && (
              <div className="field-grid">
                <NumField label={t("work.glueRate")} value={s.glueRateLbPerFt2} onChange={(v) => patch({ glueRateLbPerFt2: v })} />
                <CountField label={t("work.glueLayers")} value={s.glueLayers} min={1} max={LAYERS_MAX} onValue={(glueLayers) => patch({ glueLayers: glueLayers ?? 1 })} />
                <NumField label={t("work.glueBagLb")} value={s.glueBagLb} onChange={(v) => patch({ glueBagLb: v })} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {surfaceEditor("floor", t("work.floor"), "tile-floor-box")}
      {surfaceEditor("walls", t("work.walls"), "tile-wall-box")}

      <h3>{t("work.grout")}</h3>
      <Toggle label={t("work.grout")} checked={params.grout.enabled} onChange={(enabled) => onParams({ ...params, grout: { ...params.grout, enabled } })} />
      {params.grout.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.grout")}</span>
            <select value={params.grout.mode} onChange={(e) => onParams({ ...params, grout: { ...params.grout, mode: e.target.value === "RATE" ? "RATE" : "GEO" } })}>
              <option value="GEO">{t("work.groutGeo")}</option>
              <option value="RATE">{t("work.groutRate")}</option>
            </select>
          </label>
          {params.grout.mode === "GEO" ? (
            <>
              <NumField label={t("work.jointWidthIn")} value={params.grout.jointWidthIn} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointWidthIn: v } })} />
              <NumField label={t("work.jointDepthIn")} value={params.grout.jointDepthIn} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointDepthIn: v } })} />
              <NumField label={t("work.yieldKgPerL")} value={params.grout.yieldKgPerL} onChange={(v) => onParams({ ...params, grout: { ...params.grout, yieldKgPerL: v } })} />
            </>
          ) : (
            <NumField label={t("work.groutRateKgM2")} value={params.grout.rateKgPerM2} onChange={(v) => onParams({ ...params, grout: { ...params.grout, rateKgPerM2: v } })} />
          )}
          <NumField label={t("work.groutPackLb")} value={params.grout.packLb} onChange={(v) => onParams({ ...params, grout: { ...params.grout, packLb: v } })} />
          <NumField label={t("work.reservePct")} value={params.grout.reservePct} onChange={(v) => onParams({ ...params, grout: { ...params.grout, reservePct: v } })} maxDecimals={2} />
        </div>
      )}

      <h3>{t("work.extras")}</h3>
      <div className="field-grid">
        <CountField label={`${t("work.holes")} — ${t("room.count")}`} value={params.extras.holesCount} max={LIMITS.DISCRETE_MAX} onValue={(holesCount) => onParams({ ...params, extras: { ...params.extras, holesCount: holesCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.holesPriceMinor === null ? "" : minorToDollar(params.extras.holesPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, holesPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.corners")} — ${t("room.count")}`} value={params.extras.cornersCount} max={LIMITS.DISCRETE_MAX} onValue={(cornersCount) => onParams({ ...params, extras: { ...params.extras, cornersCount: cornersCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cornersPriceMinor === null ? "" : minorToDollar(params.extras.cornersPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cornersPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.cuts")} — ${t("room.count")}`} value={params.extras.cutsCount} max={LIMITS.DISCRETE_MAX} onValue={(cutsCount) => onParams({ ...params, extras: { ...params.extras, cutsCount: cutsCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cutsPriceMinor === null ? "" : minorToDollar(params.extras.cutsPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cutsPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
      </div>
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}

function MetricTileEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "TI"; unitSystem: "metric" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  const surfaceEditor = (key: "floor" | "walls", title: string, boxPriceId: "tile-floor-box" | "tile-wall-box") => {
    const s = params[key];
    const patch = (patch2: Partial<typeof s>) => onParams({ ...params, [key]: { ...s, ...patch2 } });
    return (
      <div>
        <h3>{title}</h3>
        <Toggle label={title} checked={s.enabled} onChange={(enabled) => patch({ enabled })} />
        {s.enabled && (
          <div className="field-grid">
            <InlinePriceField
              label={t("price.inline")}
              priceMinor={prices.get(boxPriceId) ?? null}
              onPrice={(minor) => onPrice(boxPriceId, minor)}
            />
            <NumField label={t("work.boxAreaM2")} value={s.boxAreaM2} onChange={(v) => patch({ boxAreaM2: v })} />
            <NumField label={t("work.sideMm")} value={s.sideMm} onChange={(v) => patch({ sideMm: v })} />
            <NumField label={t("work.wastePct")} value={s.wastePct} onChange={(v) => patch({ wastePct: v })} maxDecimals={2} />
            <NumField
              label={t("work.laborRateM2")}
              value={s.laborRatePerM2Minor === null ? "" : minorToDollar(s.laborRatePerM2Minor)}
              onChange={(v) => patch({ laborRatePerM2Minor: dollarToMinor(v) })}
              maxDecimals={2}
            />
          </div>
        )}
        {s.enabled && (
          <div>
            <Toggle label={t("work.glue")} checked={s.glueEnabled} onChange={(glueEnabled) => patch({ glueEnabled })} />
            {s.glueEnabled && (
              <div className="field-grid">
                <NumField label={t("work.glueRateKg")} value={s.glueRateKgPerM2} onChange={(v) => patch({ glueRateKgPerM2: v })} />
                <CountField label={t("work.glueLayers")} value={s.glueLayers} min={1} max={LAYERS_MAX} onValue={(glueLayers) => patch({ glueLayers: glueLayers ?? 1 })} />
                <NumField label={t("work.glueBagKg")} value={s.glueBagKg} onChange={(v) => patch({ glueBagKg: v })} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {surfaceEditor("floor", t("work.floor"), "tile-floor-box")}
      {surfaceEditor("walls", t("work.walls"), "tile-wall-box")}

      <h3>{t("work.grout")}</h3>
      <Toggle label={t("work.grout")} checked={params.grout.enabled} onChange={(enabled) => onParams({ ...params, grout: { ...params.grout, enabled } })} />
      {params.grout.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.grout")}</span>
            <select value={params.grout.mode} onChange={(e) => onParams({ ...params, grout: { ...params.grout, mode: e.target.value === "RATE" ? "RATE" : "GEO" } })}>
              <option value="GEO">{t("work.groutGeo")}</option>
              <option value="RATE">{t("work.groutRate")}</option>
            </select>
          </label>
          {params.grout.mode === "GEO" ? (
            <>
              <NumField label={t("work.jointWidthMm")} value={params.grout.jointWidthMm} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointWidthMm: v } })} />
              <NumField label={t("work.jointDepthMm")} value={params.grout.jointDepthMm} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointDepthMm: v } })} />
              <NumField label={t("work.yieldKgPerL")} value={params.grout.yieldKgPerL} onChange={(v) => onParams({ ...params, grout: { ...params.grout, yieldKgPerL: v } })} />
            </>
          ) : (
            <NumField label={t("work.groutRateKgM2")} value={params.grout.rateKgPerM2} onChange={(v) => onParams({ ...params, grout: { ...params.grout, rateKgPerM2: v } })} />
          )}
          <NumField label={t("work.groutPackKg")} value={params.grout.packKg} onChange={(v) => onParams({ ...params, grout: { ...params.grout, packKg: v } })} />
          <NumField label={t("work.reservePct")} value={params.grout.reservePct} onChange={(v) => onParams({ ...params, grout: { ...params.grout, reservePct: v } })} maxDecimals={2} />
        </div>
      )}

      <h3>{t("work.extras")}</h3>
      <div className="field-grid">
        <CountField label={`${t("work.holes")} — ${t("room.count")}`} value={params.extras.holesCount} max={LIMITS.DISCRETE_MAX} onValue={(holesCount) => onParams({ ...params, extras: { ...params.extras, holesCount: holesCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.holesPriceMinor === null ? "" : minorToDollar(params.extras.holesPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, holesPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.corners")} — ${t("room.count")}`} value={params.extras.cornersCount} max={LIMITS.DISCRETE_MAX} onValue={(cornersCount) => onParams({ ...params, extras: { ...params.extras, cornersCount: cornersCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cornersPriceMinor === null ? "" : minorToDollar(params.extras.cornersPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cornersPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.cuts")} — ${t("room.count")}`} value={params.extras.cutsCount} max={LIMITS.DISCRETE_MAX} onValue={(cutsCount) => onParams({ ...params, extras: { ...params.extras, cutsCount: cutsCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cutsPriceMinor === null ? "" : minorToDollar(params.extras.cutsPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cutsPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
      </div>
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}
