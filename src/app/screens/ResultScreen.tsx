/**
 * Result screen (F-05, F-06, F-11): the estimate over the core — grouped
 * lines with provenance badges ("Calculated automatically / Edited manually
 * / Added manually"), a collapsible "Why?" per line built from the calc
 * trace, manual fixes/suppression with "Return to calculation", manual
 * lines, and document markup/discount. Totals always flow through the core
 * summarizer over the effective lines.
 */

import { useEffect, useState } from "react";
import { enUS, t, GROUP_LABEL_KEYS, type MessageKey } from "../../i18n/en-US";
import { db, type ManualEditData, type RoomRecord, type WorkRecord } from "../../data/db";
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
  type AdjustmentsParams,
  type EffectiveLine,
  type PriceMap,
} from "../model/workflow";
import { serializeSnapshot } from "../model/snapshot";
import type { EstimateGroupId } from "../../core/calc";
import { documentDateFor, estimatePdfFilename, projectLabeler, workPdfInput } from "../../pdf/estimatePdfInput";
import { buildEstimatePdfData } from "../../pdf/estimatePdfData";
import { downloadFile, shareOrDownloadPdf, type ShareOutcome } from "../share";
import { Amount, BackBar, BottomNav, Button, ErrorList, MoneyField, NumField, SaveStatusBadge, Select, TextField, WhyView, type SaveStatus } from "../components";

const GROUP_KEYS = GROUP_LABEL_KEYS;

const SOURCE_KEYS = {
  auto: "result.source.auto",
  edited: "result.source.edited",
  manual: "result.source.manual",
} as const;

function lineLabel(line: EffectiveLine): string {
  return line.labelKey in enUS ? t(line.labelKey as MessageKey) : line.labelKey;
}

interface WorkState {
  room: RoomRecord;
  work: WorkRecord;
  params: ReturnType<typeof readWorkParams>;
  adjustments: AdjustmentsParams;
}

export function ResultScreen({ projectId, roomId }: { projectId: string; roomId: string }) {
  const [prices, setPrices] = useState<PriceMap | null>(null);
  const [missing, setMissing] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [workState, setWorkState] = useState<WorkState | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const [loadedPrices, room] = await Promise.all([loadPriceMap(), db.rooms.get(roomId)]);
      if (!room || room.projectUuid !== projectId) {
        setMissing(true);
        return;
      }
      const work = (await worksOfRoom(projectId, roomId))[0];
      if (!work) {
        setMissing(true);
        return;
      }
      setPrices(loadedPrices);
      setWorkState({ room, work, params: readWorkParams(work.params), adjustments: readAdjustments(work.params) });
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
  if (prices === null || workState === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
      </main>
    );
  }

  const { room, work, adjustments } = workState;
  const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices);
  const suppressedCount = work.manualEdits.filter((e) => e.kind === "suppress").length;

  /** Room-level PDF from the same snapshot structures the screen renders. */
  async function roomPdfBytes(): Promise<Uint8Array> {
    const project = await db.projects.get(projectId);
    if (!project) throw new Error(`project not found: ${projectId}`);
    const profile = await loadProfile();
    const data = buildEstimatePdfData({
      documentDate: documentDateFor(project),
      contractor: profile,
      project: { name: project.name, address: project.address, clientName: project.clientName },
      rooms: [{ roomName: room.name, works: [workPdfInput(room, work, prices!, projectTaxSpec(project))] }],
      labeler: projectLabeler(project),
      editedSuffix: "(edited)",
      currency: project.currency,
      formatLocale: project.formatLocale,
      taxLabel: t(`tax.${project.taxType}`),
    });
    // Dynamic import: pdf-lib stays out of the first-load bundle (NFR §10).
    const { renderEstimatePdf } = await import("../../pdf/render");
    return renderEstimatePdf(data);
  }

  function noteFor(outcome: ShareOutcome): string {
    return outcome === "shared" ? t("pdf.shared") : outcome === "downloaded" ? t("pdf.downloaded") : t("pdf.cancelled");
  }

  async function shareRoomPdf(): Promise<void> {
    try {
      const bytes = await roomPdfBytes();
      const outcome = await shareOrDownloadPdf(bytes, estimatePdfFilename(new Date().toISOString(), work.uuid));
      setShareNote(noteFor(outcome));
    } catch {
      setShareNote(t("share.error"));
    }
  }

  async function downloadRoomPdf(): Promise<void> {
    try {
      const bytes = await roomPdfBytes();
      downloadFile(bytes, estimatePdfFilename(new Date().toISOString(), work.uuid));
      setShareNote(t("pdf.downloaded"));
    } catch {
      setShareNote(t("share.error"));
    }
  }

  /** Persists the room with the updated manual edits and a fresh snapshot (F-12). */
  async function persist(nextEdits: ManualEditData[], nextAdjustments: AdjustmentsParams): Promise<void> {
    if (!workState) return;
    setSaveStatus("saving");
    try {
      const params: Record<string, unknown> = { ...workState.work.params, ...workState.params, adjustments: nextAdjustments, workUuid: workState.work.uuid };
      const re = estimateFromRecords(workState.room, params, nextEdits, prices!);
      await saveRoomWithWorks({
        room: workState.room,
        works: [
          {
            params,
            manualEdits: nextEdits,
            calculator: workState.work.calculator,
            resultJson: serializeSnapshot(re.base, re.effective, re.summary),
          },
        ],
      });
      setWorkState((prev) => (prev ? { ...prev, work: { ...prev.work, manualEdits: nextEdits, params } } : prev));
      setSaveStatus("saved");
    } catch {
      setSaveStatus("error");
    }
  }

  function addEdit(edit: ManualEditData): void {
    const next = [...work.manualEdits.filter((e) => !sameTarget(e, edit)), edit];
    void persist(next, adjustments);
  }

  function removeEditsFor(slotKey: string): void {
    void persist(
      work.manualEdits.filter((e) => e.kind === "manual" || e.slotKey !== slotKey),
      adjustments,
    );
  }

  return (
    <main className="app">
      <BackBar title={room.name} backHref={`#/project/${projectId}/room/${roomId}`} />
      <h1>
        {t("result.title")} <SaveStatusBadge status={saveStatus} />
      </h1>
      <p className="muted">
        {t("result.room")}: {room.name}
      </p>

      <div className="row-actions">
        <Button onClick={() => void shareRoomPdf()}>{t("pdf.share")}</Button>
        <Button kind="secondary" onClick={() => void downloadRoomPdf()}>
          {t("pdf.download")}
        </Button>
        <a className="btn btn-secondary" href={`#/project/${projectId}/pdf`}>
          {t("pdf.open")}
        </a>
      </div>
      {shareNote !== null && (
        <p className="muted" role="status">
          {shareNote}
        </p>
      )}

      {estimate.effective.length === 0 && <div className="empty">{t("result.noWorks")}</div>}

      {suppressedCount > 0 && (
        <p className="muted">
          {t("result.suppressed", { count: suppressedCount })}{' '}
          <button
            type="button"
            className="linklike"
            onClick={() =>
              void persist(
                work.manualEdits.filter((e) => e.kind !== "suppress"),
                adjustments,
              )
            }
          >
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
            addEdit({ kind: "fix", slotKey: line.slotKey, qty, unit, unitPriceMinor })
          }
          onSuppress={() => addEdit({ kind: "suppress", slotKey: line.slotKey })}
          onRestore={() => removeEditsFor(line.slotKey)}
          onRemoveManual={() =>
            void persist(
              work.manualEdits.filter((e) => !(e.kind === "manual" && e.slotKey === line.slotKey)),
              adjustments,
            )
          }
        />
      ))}

      <AddManualLine
        onAdd={(edit) => void persist([...work.manualEdits, edit], adjustments)}
        nextSlot={() => `manual-${work.manualEdits.length + 1}-${work.uuid.slice(0, 8)}`}
      />

      <AdjustmentsEditor
        adjustments={adjustments}
        summary={estimate.summary}
        onChange={(next) => {
          setWorkState((prev) => (prev ? { ...prev, adjustments: next } : prev));
          void persist(work.manualEdits, next);
        }}
      />

      <BottomNav current="projects" />
    </main>
  );
}

function sameTarget(a: ManualEditData, b: ManualEditData): boolean {
  return a.kind !== "manual" && b.kind !== "manual" && a.slotKey === b.slotKey;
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
// the suppressed-count note.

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
      <dl className="summary">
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
