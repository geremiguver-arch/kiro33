/**
 * Procurement list ("список закупок", v4 stage 4): the project's purchases
 * section. Pure model output rendered as project-screen cards, following the
 * existing section pattern (rooms, confirm, tax).
 *
 * PDF decision (documented in SPEC.md): the purchase list ships as a CSV
 * download, NOT as an extra PDF section — the estimate PDF document keeps
 * its billing shape (work lines, totals, tax) and the procurement engine
 * stays a zero-invasion addition over `estimateFromRecords` output.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { db, type ProjectRecord } from "../../data/db";
import { loadPriceMap, loadProjectData } from "../../data/repo";
import { formatProjectMoney } from "../model/format";
import { projectPurchaseList, type PurchaseList } from "../model/procurement";
import type { MessageKey } from "../../i18n";
import { BackBar, Button, DemoPaywallDialog } from "../components";
import { downloadFile } from "../share";
import { isDemoMode } from "../../demo";

const CATALOG_LABELS: Readonly<Record<string, MessageKey>> = {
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
};

/** The catalog label of a purchase row: i18n key or the imported CSV name. */
function rowLabel(priceId: string, name: string | undefined): string {
  // Catalog items have typed i18n labels; imported items use their CSV name.
  return name ?? (priceId in CATALOG_LABELS ? t(CATALOG_LABELS[priceId]!) : priceId);
}

/** Characters that force CSV quoting (delimiter, quote, newline). */
const CSV_SPECIAL_CHARS: readonly string[] = ['"', ",", ";", "\r", "\n"];

/** CSV escaping for the purchase export (quotes, delimiters, newlines). */
function csvEscape(value: string): string {
  const needsQuoting = CSV_SPECIAL_CHARS.some((ch) => value.includes(ch));
  if (!needsQuoting) return value;
  // "" escapes an embedded quote; the split/join form avoids quote-in-regex,
  // which confuses the no-hardcoded-strings scanner's literal tracking.
  return `"${value.split('"').join('""')}"`;
}

/** Purchase list → CSV text (name, category, unit, quantity, packs, amount). */
function purchaseListToCsv(list: PurchaseList): string {
  const header = "name,category,unit,quantity,packs,amount";
  const lines = list.rows.map((row) =>
    [
      row.label,
      "",
      row.unit,
      row.qtyExact
        .map((q) => `${q.n}/${q.d}`)
        .join(" + "),
      row.packs.toString(),
      row.amountMinor === null ? "" : row.amountMinor.toString(),
    ]
      .map((cell) => csvEscape(cell))
      .join(","),
  );
  return [header, ...lines].join("\r\n") + "\r\n";
}

export function ProcurementScreen({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [list, setList] = useState<PurchaseList | null>(null);
  const [missing, setMissing] = useState(false);
  // v7 stage B: the purchase list is a paywall feature — in the demo the
  // list itself renders (the calculation stays visible) but the CSV export
  // is a trigger: a click opens the friendly paywall dialog.
  const [paywall, setPaywall] = useState(false);

  useEffect(() => {
    void (async () => {
      const [prices, data] = await Promise.all([loadPriceMap(), loadProjectData(projectId)]);
      if (!data) {
        setMissing(true);
        return;
      }
      // Names of imported (non-catalog) price items for the row labels.
      const stored = await db.priceList.toArray();
      const nameById = new Map(stored.filter((item) => item.name !== undefined).map((item) => [item.id, item.name!]));
      const list = projectPurchaseList(
        data.rooms,
        data.works,
        prices,
        (priceId) => rowLabel(priceId, nameById.get(priceId)),
        (priceId) => stored.find((item) => item.id === priceId)?.unit ?? "",
      );
      setProject(data.project);
      setList(list);
    })();
  }, [projectId]);

  if (missing) {
    return (
      <main className="app">
        <h1>{t("notfound.title")}</h1>
        <p>{t("notfound.hint")}</p>
        <a href="#/">{t("nav.back")}</a>
      </main>
    );
  }
  if (project === null || list === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
      </main>
    );
  }

  const unknownCount = list.rows.filter((row) => row.hasUnknownPrice).length;

  return (
    <main className="app">
      <BackBar title={t("procurement.title")} backHref={`#/project/${projectId}`} />
      <h1>{t("procurement.title")}</h1>

      {list.rows.length === 0 && <div className="empty">{t("procurement.empty")}</div>}

      {unknownCount > 0 && (
        <p className="warning" role="status">
          {t("procurement.unknownPrice")}
        </p>
      )}

      {list.rows.map((row) => (
        <article key={row.priceId} className="card">
          <strong>{row.label}</strong>
          {row.unit !== "" && (
            <span className="muted">
              {t("procurement.perUnit", { unit: row.unit })}
            </span>
          )}
          <span className="muted">
            {t("procurement.packs")}: {row.packs.toString()}
          </span>
          <span className="total">
            {t("procurement.amount")}:{" "}
            {row.amountMinor === null
              ? "—"
              : formatProjectMoney(row.amountMinor, project.currency, project.formatLocale)}
          </span>
        </article>
      ))}

      {list.rows.length > 0 && (
        <p className="total project-total" aria-live="polite">
          {t("procurement.total")}: {formatProjectMoney(list.totalMinor, project.currency, project.formatLocale)}
        </p>
      )}

      {list.rows.length > 0 && isDemoMode() && (
        <div className="row-actions">
          <Button
            kind="secondary"
            onClick={() => setPaywall(true)}
          >
            {t("prices.export")}
          </Button>
        </div>
      )}

      {list.rows.length > 0 && !isDemoMode() && (
        <div className="row-actions">
          <Button
            kind="secondary"
            onClick={() => {
              const csv = purchaseListToCsv(list);
              downloadFile(new TextEncoder().encode(csv), `purchases-${projectId.slice(0, 8)}.csv`, "text/csv");
            }}
          >
            {t("prices.export")}
          </Button>
        </div>
      )}

      {paywall && <DemoPaywallDialog onClose={() => setPaywall(false)} />}
    </main>
  );
}
