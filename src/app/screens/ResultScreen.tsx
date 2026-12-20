/**
 * Result screen (F-05, F-06, F-11) — ALL works of the room (v2): a room
 * may hold several kinds of work, and every one of them is rendered in the
 * same result — its own calculation block with provenance badges
 * ("Calculated automatically / Edited manually / Added manually"), a
 * collapsible "Why?" per line built from the calc trace, manual
 * fixes/suppression with "Return to calculation", manual lines, and
 * document markup/discount — plus the room total over all works. The
 * room-level PDF is built from the same per-work inputs, so the invariant
 * holds: saved ⇒ visible in the result ⇒ present in the project PDF.
 * Totals always flow through the core summarizer over the effective lines.
 */

import { useEffect, useState } from "react";
import { enUS, t, GROUP_LABEL_KEYS, type MessageKey } from "../../i18n";
import { db, type ManualEditData, type ProjectRecord, type RoomRecord, type WorkRecord } from "../../data/db";
import { loadPriceMap, loadProfile, saveRoomWithWorks, worksOfRoom } from "../../data/repo";
import {
  estimateFromRecords,
  formatMinor,
  minorFromExactQty,
  parseMoneyMinor,
  projectTaxSpec,
  qtyDisplay,
  readAdjustments,
  readWorkParams,
  workTotalMinor,
  type AdjustmentsParams,
  type EffectiveLine,
  type PriceMap,
  type WorkEstimate,
  type WorkParams,
} from "../model/workflow";
import { serializeSnapshot } from "../model/snapshot";
import type { EstimateGroupId } from "../../core/calc";
import { documentDateFor, estimatePdfFilename, projectLabeler, workPdfInput } from "../../pdf/estimatePdfInput";
import { buildEstimatePdfData } from "../../pdf/estimatePdfData";
import { downloadFile, shareOrDownloadPdf, type ShareOutcome } from "../share";
import { isDemoMode } from "../../demo";
import { Amount, BackBar, BottomNav, Button, DemoPaywallDialog, ErrorList, FlowStrip, MoneyField, NumField, SaveStatusBadge, Select, TextField, WhyView, type SaveStatus } from "../components";
import { CountUp, ProgressRing } from "../motion";
import { workTitleOf } from "./result-title";

const GROUP_KEYS = GROUP_LABEL_KEYS;

const SOURCE_KEYS = {
  auto: "result.source.auto",
  edited: "result.source.edited",
  manual: "result.source.manual",
} as const;

function lineLabel(line: EffectiveLine): string {
  return line.labelKey in enUS ? t(line.labelKey as MessageKey) : line.labelKey;
}

function workTitle(work: WorkRecord): string {
  // v7 stage A fix: PA was falling into the tile branch — the paint group
  // heading read "Tiling Total". Regression: src/app/result-title.test.ts.
  return workTitleOf(work);
}

interface WorkState {
  work: WorkRecord;
  params: WorkParams;
  adjustments: AdjustmentsParams;
  estimate: WorkEstimate;
}

export function ResultScreen({ projectId, roomId }: { projectId: string; roomId: string }) {
  const [prices, setPrices] = useState<PriceMap | null>(null);
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [room, setRoom] = useState<RoomRecord | null>(null);
  const [missing, setMissing] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [workStates, setWorkStates] = useState<WorkState[] | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  // v7 stage B: room PDF share/download are paywall TRIGGERS in the demo —
  // the buttons stay visible, a click opens the friendly paywall dialog
  // instead of exporting.
  const [paywall, setPaywall] = useState(false);

  useEffect(() => {
    void (async () => {
      const [loadedPrices, loadedRoom, loadedProject] = await Promise.all([
        loadPriceMap(),
        db.rooms.get(roomId),
        db.projects.get(projectId),
      ]);
      if (!loadedRoom || loadedRoom.projectUuid !== projectId || !loadedProject) {
        setMissing(true);
        return;
      }
      const records = await worksOfRoom(projectId, roomId);
      const tax = projectTaxSpec(loadedProject);
      setPrices(loadedPrices);
      setProject(loadedProject);
      setRoom(loadedRoom);
      // Every saved work of the room gets its own result block — none is dropped.
      setWorkStates(
        records.map((work) => ({
          work,
          params: readWorkParams(work.params),
          adjustments: readAdjustments(work.params),
          estimate: estimateFromRecords(loadedRoom, work.params, work.manualEdits, loadedPrices, tax),
        })),
      );
    })();
  }, [projectId, roomId]);

  if (missing) {
    return (
      <main className="app">
        <h1>{t("notfound.title")}</h1>
        <p>{t("notfound.hint")}</p>
        <a href={`#/project/${projectId}`}>{t("nav.back")}</a>
      </main>
    );
  }
  if (prices === null || workStates === null || room === null || project === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
      </main>
    );
  }

  /** Room total over ALL works (each through the core summarizer). */
  const roomTotal = workStates.reduce((acc, ws) => acc + workTotalMinor(ws.estimate.summary), 0n);
  // Stage C: share of works with a fully evaluated document total (for the ring).
  const pricedCount = workStates.filter((ws) => ws.estimate.summary.totalMinor !== null).length;
  const pricedRatio = workStates.length === 0 ? 1 : pricedCount / workStates.length;

  const taxSpec = projectTaxSpec(project);

  /** Room-level PDF from the same snapshot structures the screen renders —
   * one block per work, so the project document never loses a saved work.
   * v6: the bytes go through the shared demo watermark gate, like every
   * other export path. */
  const roomPdfBytes = async (): Promise<Uint8Array> =>
    buildRoomPdfBytes(project, room, workStates.map((ws) => ws.work), prices);

  const noteFor = (outcome: ShareOutcome): string =>
    outcome === "shared" ? t("pdf.shared") : outcome === "downloaded" ? t("pdf.downloaded") : t("pdf.cancelled");

  const shareRoomPdf = async (): Promise<void> => {
    try {
      const bytes = await roomPdfBytes();
      const outcome = await shareOrDownloadPdf(bytes, estimatePdfFilename(new Date().toISOString(), roomId));
      setShareNote(noteFor(outcome));
    } catch {
      setShareNote(t("share.error"));
    }
  };

  const downloadRoomPdf = async (): Promise<void> => {
    try {
      const bytes = await roomPdfBytes();
      downloadFile(bytes, estimatePdfFilename(new Date().toISOString(), roomId));
      setShareNote(t("pdf.downloaded"));
    } catch {
      setShareNote(t("share.error"));
    }
  };

  /**
   * Persists one work's updated manual edits/adjustments and a fresh
   * snapshot (F-12) while keeping every other saved work of the room intact
   * — saveRoomWithWorks replaces the whole works list, so the untouched
   * works ride along with their stored parameters and snapshots.
   */
  const persist = async (workUuid: string, nextEdits: ManualEditData[], nextAdjustments: AdjustmentsParams): Promise<void> => {
    setSaveStatus("saving");
    try {
      const drafts = workStates.map((ws) => {
        if (ws.work.uuid !== workUuid) {
          return {
            params: ws.work.params,
            manualEdits: [...ws.work.manualEdits],
            calculator: ws.work.calculator,
            resultJson: ws.work.resultJson,
          };
        }
        const params: Record<string, unknown> = { ...ws.work.params, ...ws.params, adjustments: nextAdjustments, workUuid: ws.work.uuid };
        const estimate = estimateFromRecords(room, params, nextEdits, prices, taxSpec);
        return {
          params,
          manualEdits: nextEdits,
          calculator: ws.work.calculator,
          resultJson: serializeSnapshot(estimate.base, estimate.effective, estimate.summary),
        };
      });
      await saveRoomWithWorks({ room, works: drafts });
      setWorkStates((prev) =>
        prev
          ? prev.map((ws) => {
              if (ws.work.uuid !== workUuid) return ws;
              const rawParams = drafts.find((d) => d.params["workUuid"] === workUuid)?.params ?? ws.work.params;
              return {
                ...ws,
                work: { ...ws.work, manualEdits: nextEdits, params: rawParams },
                adjustments: nextAdjustments,
                estimate: estimateFromRecords(room, rawParams, nextEdits, prices, taxSpec),
              };
            })
          : prev,
      );
      setSaveStatus("saved");
    } catch {
      setSaveStatus("error");
    }
  };

  const addEdit = (edit: ManualEditData, current: WorkState): void => {
    const next = [...current.work.manualEdits.filter((e) => !sameTarget(e, edit)), edit];
    void persist(current.work.uuid, next, current.adjustments);
  };

  const removeEditsFor = (slotKey: string, current: WorkState): void => {
    void persist(
      current.work.uuid,
      current.work.manualEdits.filter((e) => e.kind === "manual" || e.slotKey !== slotKey),
      current.adjustments,
    );
  };

  return (
    <main className="app">
      <BackBar title={room.name} backHref={`#/project/${projectId}/room/${roomId}`} />
      <h1>
        {t("result.title")} <SaveStatusBadge status={saveStatus} />
      </h1>
      <FlowStrip current="result" />
      <p className="muted">
        {t("result.room")}: {room.name}
      </p>

      <div className="row-actions">
        {/* v7 stage B demo: the room PDF exports are paywall triggers — the
            buttons stay visible, a click opens the paywall dialog; the
            watermarked preview stays free. */}
        <Button onClick={() => (isDemoMode() ? setPaywall(true) : void shareRoomPdf())}>{t("pdf.share")}</Button>
        <Button kind="secondary" onClick={() => (isDemoMode() ? setPaywall(true) : void downloadRoomPdf())}>
          {t("pdf.download")}
        </Button>
        <a className="btn btn-secondary" href={`#/project/${projectId}/pdf`}>
          {t("pdf.open")}
        </a>
      </div>
      {isDemoMode() && (
        <p className="muted" role="note">
          {t("demo.pdfNote")}
        </p>
      )}
      {paywall && <DemoPaywallDialog onClose={() => setPaywall(false)} />}
      {shareNote !== null && (
        <p className="muted" role="status">
          {shareNote}
        </p>
      )}

      {workStates.length === 0 && <div className="empty">{t("result.noWorks")}</div>}

      {workStates.map((ws) => (
        <WorkResultBlock
          key={ws.work.uuid}
          state={ws}
          onAddManual={(edit) => addEdit(edit, ws)}
          onRestoreLine={(slotKey) => removeEditsFor(slotKey, ws)}
          onRestoreAllSuppressed={() =>
            void persist(
              ws.work.uuid,
              ws.work.manualEdits.filter((e) => e.kind !== "suppress"),
              ws.adjustments,
            )
          }
          onRemoveManual={(slotKey) =>
            void persist(
              ws.work.uuid,
              ws.work.manualEdits.filter((e) => !(e.kind === "manual" && e.slotKey === slotKey)),
              ws.adjustments,
            )
          }
          onChangeAdjustments={(next) => void persist(ws.work.uuid, ws.work.manualEdits, next)}
          nextManualSlot={() => `manual-${ws.work.manualEdits.length + 1}-${ws.work.uuid.slice(0, 8)}`}
        />
      ))}

      {/* Recomputed live while adjustments and edits change — announced politely.
          Stage C: the total counts up and the ring shows the priced share of
          works (the labelled text stays the accessible source of truth). */}
      <div className="result-total-row">
        <ProgressRing ratio={pricedRatio} />
        <p className="total project-total" aria-live="polite">
          {t("result.roomTotal")}: <CountUp minor={roomTotal} />
          <span className="muted result-priced">{t("result.pricedProgress", { priced: pricedCount, total: workStates.length })}</span>
        </p>
      </div>

      <BottomNav current="estimates" />
    </main>
  );
}

/**
 * The room-level PDF handed out by Share/Download (v6, exported): built
 * from the same per-work inputs the screen renders, then passed through the
 * shared demo watermark gate — module-level so the mode tests exercise the
 * exact bytes the buttons produce.
 */
export async function buildRoomPdfBytes(
  project: ProjectRecord,
  room: RoomRecord,
  works: WorkRecord[],
  prices: PriceMap,
): Promise<Uint8Array> {
  const data = buildEstimatePdfData({
    documentDate: documentDateFor(project),
    contractor: await loadProfile(),
    project: { name: project.name, address: project.address, clientName: project.clientName },
    rooms: [
      {
        roomName: room.name,
        works: works.map((work) => workPdfInput(room, work, prices, projectTaxSpec(project))),
      },
    ],
    labeler: projectLabeler(project),
    editedSuffix: t("pdf.editedSuffix"),
    currency: project.currency,
    formatLocale: project.formatLocale,
    taxLabel: t(`tax.${project.taxType}`),
    estimateConfirmed: project.status === "CONFIRMED",
  });
  // Dynamic imports: pdf-lib stays out of the first-load bundle (NFR §10).
  const { renderEstimatePdf } = await import("../../pdf/render");
  const { maybeAddDemoWatermark } = await import("../../pdf/demo-watermark");
  return maybeAddDemoWatermark(await renderEstimatePdf(data));
}

function sameTarget(a: ManualEditData, b: ManualEditData): boolean {
  return a.kind !== "manual" && b.kind !== "manual" && a.slotKey === b.slotKey;
}

/** One saved work of the room: its own calculation, lines and adjustments. */
function WorkResultBlock({
  state,
  onAddManual,
  onRestoreLine,
  onRestoreAllSuppressed,
  onRemoveManual,
  onChangeAdjustments,
  nextManualSlot,
}: {
  state: WorkState;
  onAddManual: (edit: ManualEditData) => void;
  onRestoreLine: (slotKey: string) => void;
  onRestoreAllSuppressed: () => void;
  onRemoveManual: (slotKey: string) => void;
  onChangeAdjustments: (next: AdjustmentsParams) => void;
  nextManualSlot: () => string;
}) {
  const { work, adjustments, estimate } = state;
  const suppressedCount = work.manualEdits.filter((e) => e.kind === "suppress").length;

  return (
    <section className="work-result">
      <h2>
        {workTitle(work)}{" "}
        <span className="muted">
          {t("estimate.total")}: {formatMinor(workTotalMinor(estimate.summary))}
        </span>
      </h2>

      {estimate.effective.length === 0 && <div className="empty">{t("result.noWorks")}</div>}

      {suppressedCount > 0 && (
        <p className="muted">
          {t("result.suppressed", { count: suppressedCount })}{" "}
          <button type="button" className="linklike" onClick={onRestoreAllSuppressed}>
            {t("result.restore")}
          </button>
        </p>
      )}

      <ErrorList messages={[...estimate.base.errors.map((e) => e.message)]} />

      {estimate.effective.map((line) => (
        <LineCard
          key={line.slotKey}
          line={line}
          isManual={line.source === "manual"}
          hasEdits={work.manualEdits.some((e) => e.kind !== "manual" && e.slotKey === line.slotKey)}
          onFix={(qty, unitPriceMinor, unit) =>
            onAddManual({ kind: "fix", slotKey: line.slotKey, qty, unit, unitPriceMinor })
          }
          onSuppress={() => onAddManual({ kind: "suppress", slotKey: line.slotKey })}
          onRestore={() => onRestoreLine(line.slotKey)}
          onRemoveManual={() => onRemoveManual(line.slotKey)}
        />
      ))}

      <AddManualLine onAdd={onAddManual} nextSlot={nextManualSlot} />

      <AdjustmentsEditor adjustments={adjustments} summary={estimate.summary} onChange={onChangeAdjustments} />
    </section>
  );
}

function LineCard({
  line,
  isManual,
  hasEdits,
  onFix,
  onSuppress,
  onRestore,
  onRemoveManual,
}: {
  line: EffectiveLine;
  isManual: boolean;
  hasEdits: boolean;
  onFix: (qty: string | null, unitPriceMinor: number | null, unit: string | null) => void;
  onSuppress: () => void;
  onRestore: () => void;
  onRemoveManual: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [unit, setUnit] = useState("");

  const sourceLabel = t(SOURCE_KEYS[line.source]);
  const priceDisplay =
    line.unitPriceExact !== null ? formatMinor(minorFromExactQty(line.unitPriceExact)) : "—";

  return (
    <article className={`card line-card source-${line.source}`}>
      <div className="line-head">
        <strong>{lineLabel(line)}</strong>
        <span className={`source-badge source-${line.source}`}>{sourceLabel}</span>
      </div>
      <dl className="summary">
        <dt>{t("result.qty")}</dt>
        <dd>{qtyDisplay(line)}</dd>
        {line.packs !== null && (
          <>
            <dt>{t("result.packs")}</dt>
            <dd>{line.packs.toString()}</dd>
          </>
        )}
        <dt>{t("result.price")}</dt>
        <dd>{priceDisplay}</dd>
        <dt>{t("result.amount")}</dt>
        <dd>
          <Amount minor={line.amountMinor} incomplete={line.status === "incomplete"} />
        </dd>
      </dl>

      <WhyView steps={line.trace} unitPrice={priceDisplay} />

      {editing ? (
        <div className="row-actions">
          <NumField label={t("result.fixQty")} value={qty} onChange={setQty} />
          <MoneyField label={t("result.fixPrice")} value={price} onChange={setPrice} />
          <TextField label={t("result.fixUnit")} value={unit} onChange={setUnit} />
          <Button
            onClick={() => {
              onFix(qty === "" ? null : qty, price === "" ? null : parseMoneyMinor(price), unit === "" ? null : unit);
              setEditing(false);
            }}
          >
            {t("common.apply")}
          </Button>
          <Button kind="secondary" onClick={() => setEditing(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        <div className="row-actions">
          {line.source === "auto" && (
            <>
              <Button kind="secondary" onClick={() => setEditing(true)}>
                {t("result.fix")}
              </Button>
              <Button kind="secondary" onClick={onSuppress}>
                {t("result.suppress")}
              </Button>
            </>
          )}
          {(line.source === "edited" || hasEdits) && (
            <Button kind="secondary" onClick={onRestore}>
              {t("result.restore")}
            </Button>
          )}
          {isManual && (
            <Button kind="danger" onClick={onRemoveManual}>
              {t("result.removeManual")}
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

// Hidden (suppressed) lines have no card; the restore-all control lives in
// the suppressed-count note of each work block.

function AddManualLine({ onAdd, nextSlot }: { onAdd: (edit: ManualEditData) => void; nextSlot: () => string }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [qty, setQty] = useState("");
  const [price, setPrice] = useState("");
  const [groupId, setGroupId] = useState<EstimateGroupId>("MATERIALS");

  if (!open) {
    return (
      <Button kind="secondary" onClick={() => setOpen(true)}>
        {t("result.addManual")}
      </Button>
    );
  }

  const parsedPrice = price === "" ? null : parseMoneyMinor(price);
  return (
    <div className="card">
      <h3>{t("result.addManual")}</h3>
      <TextField label={t("result.manualLabel")} value={label} onChange={setLabel} />
      <NumField label={t("result.qty")} value={qty} onChange={setQty} />
      <MoneyField label={t("result.price")} value={price} onChange={setPrice} />
      <Select
        label={t("result.manualGroup")}
        value={groupId}
        onChange={setGroupId}
        options={(Object.keys(GROUP_KEYS) as EstimateGroupId[]).map((g) => ({
          value: g,
          label: t(GROUP_KEYS[g]),
        }))}
      />
      <div className="row-actions">
        <Button
          disabled={label.trim() === "" || qty === "" || parsedPrice === null}
          onClick={() => {
            onAdd({
              kind: "manual",
              slotKey: nextSlot(),
              label: label.trim(),
              groupId,
              qty,
              unit: "pcs",
              unitPriceMinor: parsedPrice,
            });
            setOpen(false);
            setLabel("");
            setQty("");
            setPrice("");
          }}
        >
          {t("common.add")}
        </Button>
        <Button kind="secondary" onClick={() => setOpen(false)}>
          {t("common.cancel")}
        </Button>
      </div>
    </div>
  );
}

function AdjustmentsEditor({
  adjustments,
  summary,
  onChange,
}: {
  adjustments: AdjustmentsParams;
  summary: {
    subtotalMinor: bigint;
    upliftTotalMinor: bigint;
    discountTotalMinor: bigint;
    docNetMinor: bigint | null;
    knownPartMinor: bigint;
    unevaluatedLines: number;
    taxType: "SALES_TAX" | "VAT";
    taxMode: "NONE" | "EXCLUSIVE" | "INCLUSIVE";
    taxTotalMinor: bigint | null;
    taxIncluded: boolean;
    totalMinor: bigint | null;
  };
  onChange: (next: AdjustmentsParams) => void;
}) {
  return (
    <div className="card">
      <h3>{t("result.markup")} / {t("result.discount")}</h3>
      <div className="field-grid">
        <Select
          label={t("result.markup")}
          value={adjustments.upliftMode}
          onChange={(upliftMode) => onChange({ ...adjustments, upliftMode })}
          options={[
            { value: "NONE", label: t("result.none") },
            { value: "MARKUP", label: t("result.markup") },
            { value: "MARGIN", label: t("result.margin") },
          ]}
        />
        {adjustments.upliftMode !== "NONE" && (
          <NumField
            label={t("result.upliftPct")}
            value={adjustments.upliftPct}
            onChange={(upliftPct) => onChange({ ...adjustments, upliftPct })}
            maxDecimals={2}
          />
        )}
        <Select
          label={t("result.discount")}
          value={adjustments.discountMode}
          onChange={(discountMode) => onChange({ ...adjustments, discountMode })}
          options={[
            { value: "NONE", label: t("result.none") },
            { value: "PERCENT", label: t("result.discountPercent") },
            { value: "FIXED", label: t("result.discountFixed") },
          ]}
        />
        {adjustments.discountMode !== "NONE" && (
          <MoneyField
            label={adjustments.discountMode === "FIXED" ? t("result.discountFixed") : t("result.discountPercent")}
            value={adjustments.discountValue}
            onChange={(discountValue) => onChange({ ...adjustments, discountValue })}
          />
        )}
      </div>
      <dl className="summary" aria-live="polite">
        <dt>{t("result.subtotal")}</dt>
        <dd>{formatMinor(summary.subtotalMinor)}</dd>
        <dt>{t("result.markup")}</dt>
        <dd>{formatMinor(summary.upliftTotalMinor)}</dd>
        <dt>{t("result.discount")}</dt>
        <dd>{formatMinor(summary.discountTotalMinor)}</dd>
        {summary.taxMode !== "NONE" && (
          <>
            <dt>{t(`tax.${summary.taxType}`)}{summary.taxIncluded ? ` (${t("tax.includedNote")})` : ""}</dt>
            <dd>{summary.taxTotalMinor === null ? "—" : formatMinor(summary.taxTotalMinor)}</dd>
          </>
        )}
        <dt>{summary.totalMinor === null ? t("result.knownPart") : t("result.docNet")}</dt>
        <dd className="total">{formatMinor(summary.totalMinor ?? summary.knownPartMinor)}</dd>
      </dl>
      {summary.taxMode !== "NONE" && summary.taxTotalMinor === null && (
        <p className="warning">{t("tax.incomplete")}</p>
      )}
      {summary.docNetMinor === null && summary.unevaluatedLines > 0 && (
        <p className="warning">{t("result.unevaluated", { count: summary.unevaluatedLines })}</p>
      )}
    </div>
  );
}
