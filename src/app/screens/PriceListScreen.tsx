/**
 * Price list (F-10, MVP): local materials with demo prices, user-editable.
 * Prices are integer minor units (cents); demo values are flagged as
 * placeholders.
 *
 * v4 stage 4: CSV import/export. Import runs file → parse → preview
 * (accepted/rejected counts + per-line reasons) → mode select → ConfirmDialog
 * → one-transaction apply — the same pattern as the backup import (§9.3).
 * Export writes the lossless form (id column, integer minor-unit prices).
 */

import { useEffect, useRef, useState } from "react";
import { t, type MessageKey } from "../../i18n";
import { db, type PriceItemRecord } from "../../data/db";
import { loadPriceMap, savePriceMinor } from "../../data/repo";
import { applyPriceCsv, exportPriceCsv, parsePriceCsv, type PriceCsvParseResult, type PriceImportMode } from "../../data/price-csv";
import { isDemoMode } from "../../demo";
import { DEFAULT_PRICE_LIST } from "../../data/defaults";
import { downloadFile } from "../share";
import { formatMinor, parseMoneyMinor, type PriceMap } from "../model/workflow";
import { BottomNav, Button, ConfirmDialog, DemoPaywallDialog, MoneyField, Select } from "../components";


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

/** A rendered price row: catalog item (i18n label) or imported CSV item. */
interface PriceRowView {
  id: string;
  label: string;
  category: string | null;
  unit: string | null;
  priceMinor: number;
}

/** Catalog rows first (in DEFAULT_PRICE_LIST order), then imported rows by name. */
function buildRowViews(stored: PriceItemRecord[]): PriceRowView[] {
  const byId = new Map(stored.map((item) => [item.id, item]));
  const catalog: PriceRowView[] = DEFAULT_PRICE_LIST.flatMap((item) => {
    const record = byId.get(item.id);
    if (record === undefined) return [];
    byId.delete(item.id);
    return [{
      id: item.id,
      label: t(PRICE_LABEL_KEYS[item.id as CatalogId]),
      category: record.category ?? null,
      unit: record.unit ?? null,
      priceMinor: record.priceMinor,
    }];
  });
  const imported = [...byId.values()]
    .sort((a, b) => (a.name ?? a.id).localeCompare(b.name ?? b.id))
    .map((record) => ({
      id: record.id,
      label: record.name ?? record.id,
      category: record.category ?? null,
      unit: record.unit ?? null,
      priceMinor: record.priceMinor,
    }));
  return [...catalog, ...imported];
}

export function PriceListScreen() {
  const [prices, setPrices] = useState<PriceMap | null>(null);
  const [rows, setRows] = useState<PriceRowView[] | null>(null);
  // v7 stage A fix: the input is a draft that NEVER clears on save — the
  // saved price stays visible until the next edit. A null draft shows the
  // current price as the draft so the field is never empty after a save.
  const [drafts, setDrafts] = useState<Partial<Record<string, string>>>({});
  // Per-row saved flash: "Saved" stays visible on the card until the next edit.
  const [savedIds, setSavedIds] = useState<ReadonlySet<string>>(new Set());

  // CSV import state: parse → preview → mode → confirm.
  const importInput = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<PriceCsvParseResult | null>(null);
  const [importMode, setImportMode] = useState<PriceImportMode>("add");
  const [pendingApply, setPendingApply] = useState(false);
  const [importNote, setImportNote] = useState<string | null>(null);
  const [importError, setImportError] = useState(false);
  // v7 stage B: the price list is a paywall feature — in the demo the whole
  // screen is a trigger: a friendly dialog explains, editing stays blocked.
  const [paywall, setPaywall] = useState(false);

  useEffect(() => {
    void refresh();
  }, []);

  async function refresh(): Promise<void> {
    const map = await loadPriceMap();
    const stored = await db.priceList.toArray();
    setPrices(map);
    setRows(buildRowViews(stored));
  }

  if (prices === null || rows === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
      </main>
    );
  }

  /** Marks a row saved and clears its mark as soon as the value is edited again. */
  function onDraftChange(id: string, value: string): void {
    setDrafts((prev) => ({ ...prev, [id]: value }));
    setSavedIds((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }

  async function save(id: string): Promise<void> {
    const raw = drafts[id];
    if (raw === undefined) return;
    const minor = parseMoneyMinor(raw);
    if (minor === null) return;
    await savePriceMinor(id, minor);
    await refresh();
    // The field keeps the entered value; the card shows "Saved" until the
    // next edit (v7 stage A — the empty-field defect).
    setSavedIds((prev) => new Set(prev).add(id));
  }

  async function onImportFile(file: File): Promise<void> {
    setImportError(false);
    setImportNote(null);
    const text = await file.text();
    setParsed(parsePriceCsv(text));
  }

  async function applyImport(): Promise<void> {
    if (parsed === null) return;
    try {
      const count = await applyPriceCsv(parsed, importMode);
      setParsed(null);
      setImportNote(t("prices.imported") + " — " + t("prices.previewSummary", { accepted: count, rejected: parsed.rejected.length }));
      await refresh();
    } catch {
      setImportError(true);
    }
  }

  async function exportCsv(): Promise<void> {
    const csv = await exportPriceCsv();
    downloadFile(new TextEncoder().encode(csv), `smetamaster-prices-${new Date().toISOString().slice(0, 10)}.csv`, "text/csv");
  }

  return (
    <main className="app">
      <h1>{t("prices.title")}</h1>
      <p className="warning">{t("prices.demoNote")}</p>

      {isDemoMode() && paywall && <DemoPaywallDialog onClose={() => setPaywall(false)} />}

      {rows.map((row) => {
        const current = BigInt(prices.get(row.id) ?? row.priceMinor);
        // v7 stage A: an untouched draft shows the current price — the field
        // is never empty, the draft survives the save.
        const draft = drafts[row.id] ?? formatMinor(current);
        const parsedDraft = parseMoneyMinor(draft);
        const unchanged = parsedDraft !== null && parsedDraft === Number(current);
        return (
          <article key={row.id} className="card">
            <strong>{row.label}</strong>
            {(row.category !== null || row.unit !== null) && (
              <span className="muted">
                {[row.category, row.unit].filter((v) => v !== null).join(" · ")}
              </span>
            )}
            {savedIds.has(row.id) && (
              <p className="muted" role="status">
                {t("prices.saved")}
              </p>
            )}
            <div className="row-actions">
              <MoneyField
                label={t("result.price")}
                value={draft}
                onChange={(v) => onDraftChange(row.id, v)}
              />
              <Button onClick={() => (isDemoMode() ? setPaywall(true) : void save(row.id))} disabled={parsedDraft === null || unchanged}>
                {t("common.save")}
              </Button>
            </div>
            {parsedDraft === null && (
              <p className="field-error">{draft.trim() === "" ? t("input.moneyEmpty") : t("input.moneyInvalid")}</p>
            )}
          </article>
        );
      })}

      <section>
        <h2>{t("prices.import")}</h2>
        <p className="muted">{t("prices.header")}</p>
        {isDemoMode() ? (
          <p className="muted">{t("demo.unavailable")}</p>
        ) : (
        <div className="row-actions">
          <Button kind="secondary" onClick={() => importInput.current?.click()}>
            {t("prices.import")}
          </Button>
          <Button kind="secondary" onClick={() => void exportCsv()}>
            {t("prices.export")}
          </Button>
        </div>
        )}
        <input
          ref={importInput}
          type="file"
          accept=".csv,text/csv"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void onImportFile(file);
            e.target.value = "";
          }}
        />
        {importNote !== null && <p className="muted">{importNote}</p>}
        {importError && (
          <p className="warning" role="alert">
            {t("prices.importFailed")}
          </p>
        )}
      </section>

      {parsed !== null && (
        <section aria-label={t("prices.previewTitle")}>
          <h2>{t("prices.previewTitle")}</h2>
          <p className="muted">
            {t("prices.previewSummary", { accepted: parsed.rows.length, rejected: parsed.rejected.length })}
          </p>

          <Select<PriceImportMode>
            label={t("prices.importMode")}
            value={importMode}
            options={[
              { value: "add", label: t("prices.modeAdd") },
              { value: "replace", label: t("prices.modeReplace") },
            ]}
            onChange={setImportMode}
          />

          {parsed.rows.slice(0, 10).map((row) => (
            <article key={row.id} className="card">
              <strong>{row.name}</strong>
              <span className="muted">
                {[row.category, row.unit].filter((v) => v !== null).join(" · ")} — {formatMinor(BigInt(row.priceMinor))}
              </span>
            </article>
          ))}
          {parsed.rows.length > 10 && <p className="muted">…</p>}

          {parsed.rejected.length > 0 && (
            <div className="errors" role="alert">
              <strong>{t("prices.rejectedRows")}</strong>
              <ul>
                {parsed.rejected.slice(0, 10).map((r) => {
                  const reasonKey = `prices.reject.${r.reason}` as MessageKey;
                  return (
                    <li key={r.line}>
                      {r.line}: {t(reasonKey)}
                    </li>
                  );
                })}
              </ul>
              {parsed.rejected.length > 10 && <p className="muted">…</p>}
            </div>
          )}

          <div className="row-actions">
            <Button
              disabled={parsed.rows.length === 0}
              onClick={() => setPendingApply(true)}
            >
              {t("common.apply")}
            </Button>
            <Button kind="secondary" onClick={() => setParsed(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        </section>
      )}

      {pendingApply && parsed !== null && (
        <ConfirmDialog
          danger={importMode === "replace"}
          message={
            importMode === "replace"
              ? t("prices.replaceConfirm")
              : t("prices.addConfirm", { count: parsed.rows.length })
          }
          onConfirm={() => {
            setPendingApply(false);
            void applyImport();
          }}
          onCancel={() => setPendingApply(false)}
        />
      )}

      <BottomNav current="prices" />
    </main>
  );
}
