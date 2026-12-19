/**
 * Plaster calculator form (F-04), imperial and metric variants, extracted
 * from RoomScreen. Pure parameter editors: they only patch the params draft.
 */

import { t } from "../../i18n";
import { LIMITS } from "../../core/units";
import { MoneyField, NumField, CountField, Toggle } from "../components";
import type { WorkParams } from "../model/workflow";
import { InlinePriceField, dollarToMinor, minorToDollar, LAYERS_MAX } from "./work-form-shared";
import type { PriceMap } from "../model/workflow";

export function PlasterEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "PL" };
  onParams: (p: WorkParams) => void;
  /** Price list snapshot for the inline price fields (v7 stage A). */
  prices: PriceMap;
  /** Writes a valid inline price through to the price list. */
  onPrice: (id: string, minor: number) => void;
}) {
  return params.unitSystem === "metric" ? (
    <MetricPlasterEditor params={params} onParams={onParams} prices={prices} onPrice={onPrice} />
  ) : (
    <ImperialPlasterEditor params={params} onParams={onParams} prices={prices} onPrice={onPrice} />
  );
}

function ImperialPlasterEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "PL"; unitSystem: "imperial" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  return (
    <div>
      <h3>{t("work.main")}</h3>
      <div className="field-grid">
        <InlinePriceField
          label={t("price.inline")}
          priceMinor={prices.get("plaster-mix-bag") ?? null}
          onPrice={(minor) => onPrice("plaster-mix-bag", minor)}
        />
        <NumField label={t("work.thicknessIn")} value={params.thicknessIn} onChange={(v) => onParams({ ...params, thicknessIn: v })} />
        <CountField label={t("work.layers")} value={params.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, layers: layers ?? 1 })} />
        <NumField label={t("work.rateLbFt2In")} value={params.rateLbPerFt2PerIn} onChange={(v) => onParams({ ...params, rateLbPerFt2PerIn: v })} />
        <NumField label={t("work.bagLb")} value={params.bagLb} onChange={(v) => onParams({ ...params, bagLb: v })} />
        <NumField label={t("work.reservePct")} value={params.reservePct} onChange={(v) => onParams({ ...params, reservePct: v })} maxDecimals={2} />
        <NumField label={t("work.laborRate")} value={params.laborRatePerSqftMinor === null ? "" : minorToDollar(params.laborRatePerSqftMinor)} onChange={(v) => onParams({ ...params, laborRatePerSqftMinor: dollarToMinor(v) })} maxDecimals={2} />
        <NumField label={t("work.laborCoef")} value={params.laborCoef} onChange={(v) => onParams({ ...params, laborCoef: v })} />
      </div>

      <h3>{t("work.primer")}</h3>
      <Toggle label={t("work.primer")} checked={params.primer.enabled} onChange={(enabled) => onParams({ ...params, primer: { ...params.primer, enabled } })} />
      {params.primer.enabled && (
        <div className="field-grid">
          <NumField label={t("work.primerRate")} value={params.primer.rateGalPer100Ft2} onChange={(v) => onParams({ ...params, primer: { ...params.primer, rateGalPer100Ft2: v } })} />
          <CountField label={t("work.primerLayers")} value={params.primer.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, primer: { ...params.primer, layers: layers ?? 1 } })} />
          <NumField label={t("work.primerPackL")} value={params.primer.packL} onChange={(v) => onParams({ ...params, primer: { ...params.primer, packL: v } })} />
        </div>
      )}

      <h3>{t("work.beacons")}</h3>
      <Toggle label={t("work.beacons")} checked={params.beacons.enabled} onChange={(enabled) => onParams({ ...params, beacons: { ...params.beacons, enabled } })} />
      {params.beacons.enabled && (
        <div className="field-grid">
          <NumField label={t("work.beaconStepIn")} value={params.beacons.stepIn} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, stepIn: v } })} />
          <NumField label={t("work.beaconLengthFt")} value={params.beacons.lengthFt} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, lengthFt: v } })} />
          <NumField label={t("work.reservePct")} value={params.beacons.reservePct} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, reservePct: v } })} maxDecimals={2} />
          <CountField
            label={t("work.beaconManual")}
            value={params.beacons.manualCount}
            max={LIMITS.DISCRETE_MAX}
            allowEmpty
            onValue={(manualCount) => onParams({ ...params, beacons: { ...params.beacons, manualCount } })}
          />
        </div>
      )}

      <h3>{t("work.mesh")}</h3>
      <Toggle label={t("work.mesh")} checked={params.mesh.enabled} onChange={(enabled) => onParams({ ...params, mesh: { ...params.mesh, enabled } })} />
      {params.mesh.enabled && (
        <div className="field-grid">
          <NumField label={t("work.reservePct")} value={params.mesh.reservePct} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, reservePct: v } })} maxDecimals={2} />
          <NumField label={t("work.meshRollFt2")} value={params.mesh.rollAreaFt2} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, rollAreaFt2: v } })} />
        </div>
      )}

      <h3>{t("work.delivery")}</h3>
      <Toggle label={t("work.delivery")} checked={params.delivery.enabled} onChange={(enabled) => onParams({ ...params, delivery: { ...params.delivery, enabled } })} />
      {params.delivery.enabled && (
        <div className="field-grid">
          <MoneyField
            label={t("work.deliveryAmount")}
            value={params.delivery.amountMinor === null ? "" : minorToDollar(params.delivery.amountMinor)}
            onChange={(v) => onParams({ ...params, delivery: { ...params.delivery, amountMinor: dollarToMinor(v) } })}
          />
        </div>
      )}

      <h3>{t("work.lifting")}</h3>
      <Toggle label={t("work.lifting")} checked={params.lifting.enabled} onChange={(enabled) => onParams({ ...params, lifting: { ...params.lifting, enabled } })} />
      {params.lifting.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.lifting")}</span>
            <select
              value={params.lifting.mode}
              onChange={(e) => onParams({ ...params, lifting: { ...params.lifting, mode: e.target.value === "PER_BAG" ? "PER_BAG" : "FIXED" } })}
            >
              <option value="FIXED">{t("work.liftingFixed")}</option>
              <option value="PER_BAG">{t("work.liftingPerBag")}</option>
            </select>
          </label>
          {params.lifting.mode === "FIXED" ? (
            <MoneyField
              label={t("work.deliveryAmount")}
              value={params.lifting.amountMinor === null ? "" : minorToDollar(params.lifting.amountMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, amountMinor: dollarToMinor(v) } })}
            />
          ) : (
            <MoneyField
              label={t("work.liftingPerBagPrice")}
              value={params.lifting.pricePerBagMinor === null ? "" : minorToDollar(params.lifting.pricePerBagMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, pricePerBagMinor: dollarToMinor(v) } })}
            />
          )}
        </div>
      )}
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}

function MetricPlasterEditor({
  params,
  onParams,
  prices,
  onPrice,
}: {
  params: WorkParams & { kind: "PL"; unitSystem: "metric" };
  onParams: (p: WorkParams) => void;
  prices: PriceMap;
  onPrice: (id: string, minor: number) => void;
}) {
  return (
    <div>
      <h3>{t("work.main")}</h3>
      <div className="field-grid">
        <InlinePriceField
          label={t("price.inline")}
          priceMinor={prices.get("plaster-mix-bag") ?? null}
          onPrice={(minor) => onPrice("plaster-mix-bag", minor)}
        />
        <NumField label={t("work.thicknessMm")} value={params.thicknessMm} onChange={(v) => onParams({ ...params, thicknessMm: v })} />
        <CountField label={t("work.layers")} value={params.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, layers: layers ?? 1 })} />
        <NumField label={t("work.rateKgM2Mm")} value={params.rateKgPerM2PerMm} onChange={(v) => onParams({ ...params, rateKgPerM2PerMm: v })} />
        <NumField label={t("work.bagKg")} value={params.bagKg} onChange={(v) => onParams({ ...params, bagKg: v })} />
        <NumField label={t("work.reservePct")} value={params.reservePct} onChange={(v) => onParams({ ...params, reservePct: v })} maxDecimals={2} />
        <NumField
          label={t("work.laborRateM2")}
          value={params.laborRatePerM2Minor === null ? "" : minorToDollar(params.laborRatePerM2Minor)}
          onChange={(v) => onParams({ ...params, laborRatePerM2Minor: dollarToMinor(v) })}
          maxDecimals={2}
        />
        <NumField label={t("work.laborCoef")} value={params.laborCoef} onChange={(v) => onParams({ ...params, laborCoef: v })} />
      </div>

      <h3>{t("work.primer")}</h3>
      <Toggle label={t("work.primer")} checked={params.primer.enabled} onChange={(enabled) => onParams({ ...params, primer: { ...params.primer, enabled } })} />
      {params.primer.enabled && (
        <div className="field-grid">
          <NumField label={t("work.primerRateL")} value={params.primer.rateLPerM2} onChange={(v) => onParams({ ...params, primer: { ...params.primer, rateLPerM2: v } })} />
          <CountField label={t("work.primerLayers")} value={params.primer.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, primer: { ...params.primer, layers: layers ?? 1 } })} />
          <NumField label={t("work.primerPackL")} value={params.primer.packL} onChange={(v) => onParams({ ...params, primer: { ...params.primer, packL: v } })} />
        </div>
      )}

      <h3>{t("work.beacons")}</h3>
      <Toggle label={t("work.beacons")} checked={params.beacons.enabled} onChange={(enabled) => onParams({ ...params, beacons: { ...params.beacons, enabled } })} />
      {params.beacons.enabled && (
        <div className="field-grid">
          <NumField label={t("work.beaconStepM")} value={params.beacons.stepM} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, stepM: v } })} />
          <NumField label={t("work.beaconLengthM")} value={params.beacons.lengthM} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, lengthM: v } })} />
          <NumField label={t("work.reservePct")} value={params.beacons.reservePct} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, reservePct: v } })} maxDecimals={2} />
          <CountField
            label={t("work.beaconManual")}
            value={params.beacons.manualCount}
            max={LIMITS.DISCRETE_MAX}
            allowEmpty
            onValue={(manualCount) => onParams({ ...params, beacons: { ...params.beacons, manualCount } })}
          />
        </div>
      )}

      <h3>{t("work.mesh")}</h3>
      <Toggle label={t("work.mesh")} checked={params.mesh.enabled} onChange={(enabled) => onParams({ ...params, mesh: { ...params.mesh, enabled } })} />
      {params.mesh.enabled && (
        <div className="field-grid">
          <NumField label={t("work.reservePct")} value={params.mesh.reservePct} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, reservePct: v } })} maxDecimals={2} />
          <NumField label={t("work.meshRollM2")} value={params.mesh.rollAreaM2} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, rollAreaM2: v } })} />
        </div>
      )}

      <h3>{t("work.delivery")}</h3>
      <Toggle label={t("work.delivery")} checked={params.delivery.enabled} onChange={(enabled) => onParams({ ...params, delivery: { ...params.delivery, enabled } })} />
      {params.delivery.enabled && (
        <div className="field-grid">
          <MoneyField
            label={t("work.deliveryAmount")}
            value={params.delivery.amountMinor === null ? "" : minorToDollar(params.delivery.amountMinor)}
            onChange={(v) => onParams({ ...params, delivery: { ...params.delivery, amountMinor: dollarToMinor(v) } })}
          />
        </div>
      )}

      <h3>{t("work.lifting")}</h3>
      <Toggle label={t("work.lifting")} checked={params.lifting.enabled} onChange={(enabled) => onParams({ ...params, lifting: { ...params.lifting, enabled } })} />
      {params.lifting.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.lifting")}</span>
            <select
              value={params.lifting.mode}
              onChange={(e) => onParams({ ...params, lifting: { ...params.lifting, mode: e.target.value === "PER_BAG" ? "PER_BAG" : "FIXED" } })}
            >
              <option value="FIXED">{t("work.liftingFixed")}</option>
              <option value="PER_BAG">{t("work.liftingPerBag")}</option>
            </select>
          </label>
          {params.lifting.mode === "FIXED" ? (
            <MoneyField
              label={t("work.deliveryAmount")}
              value={params.lifting.amountMinor === null ? "" : minorToDollar(params.lifting.amountMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, amountMinor: dollarToMinor(v) } })}
            />
          ) : (
            <MoneyField
              label={t("work.liftingPerBagPrice")}
              value={params.lifting.pricePerBagMinor === null ? "" : minorToDollar(params.lifting.pricePerBagMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, pricePerBagMinor: dollarToMinor(v) } })}
            />
          )}
        </div>
      )}
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}
