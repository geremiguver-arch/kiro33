/**
 * Price list (F-10, MVP): local materials with demo prices, user-editable.
 * Prices are integer minor units (cents); demo values are flagged as
 * placeholders.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { loadPriceMap, savePriceMinor } from "../../data/repo";
import { DEFAULT_PRICE_LIST } from "../../data/defaults";
import { formatMinor, parseMoneyMinor, type PriceMap } from "../model/workflow";
import { BottomNav, Button, MoneyField } from "../components";

const PRICE_LABEL_KEYS = {
  "plaster-mix-bag": "price.plaster-mix-bag",
  "primer-pack": "price.primer-pack",
  beacons: "price.beacons",
  "mesh-roll": "price.mesh-roll",
  "tile-floor-box": "price.tile-floor-box",
  "tile-wall-box": "price.tile-wall-box",
  "glue-bag": "price.glue-bag",
  "grout-pack": "price.grout-pack",
  "paint-pack": "price.paint-pack",
  "putty-bag": "price.putty-bag",
} as const;

type CatalogId = keyof typeof PRICE_LABEL_KEYS;

export function PriceListScreen() {
  const [prices, setPrices] = useState<PriceMap | null>(null);
  const [drafts, setDrafts] = useState<Partial<Record<CatalogId, string>>>({});
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    void loadPriceMap().then(setPrices);
  }, []);

  if (prices === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
      </main>
    );
  }

  async function save(id: CatalogId): Promise<void> {
    const raw = drafts[id];
    if (raw === undefined) return;
    const minor = parseMoneyMinor(raw);
    if (minor === null) return;
    await savePriceMinor(id, minor);
    setPrices(await loadPriceMap());
    setDrafts((prev) => ({ ...prev, [id]: undefined }));
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1500);
  }

  return (
    <main className="app">
      <h1>{t("prices.title")}</h1>
      <p className="warning">{t("prices.demoNote")}</p>
      {savedFlash && <p className="muted">{t("prices.saved")}</p>}

      {DEFAULT_PRICE_LIST.map(({ id, priceMinor }) => {
        const catalogId = id as CatalogId;
        const labelKey = PRICE_LABEL_KEYS[catalogId];
        const current = BigInt(prices.get(id) ?? priceMinor);
        const draft = drafts[catalogId];
        return (
          <article key={id} className="card">
            <strong>{t(labelKey)}</strong>
            <span className="muted">{formatMinor(current)}</span>
            <div className="row-actions">
              <MoneyField
                label={t("result.price")}
                value={draft ?? ""}
                onChange={(v) => setDrafts((prev) => ({ ...prev, [catalogId]: v }))}
              />
              <Button onClick={() => void save(catalogId)} disabled={parseMoneyMinor(draft ?? "") === null}>
                {t("common.save")}
              </Button>
            </div>
          </article>
        );
      })}

      <BottomNav current="prices" />
    </main>
  );
}
