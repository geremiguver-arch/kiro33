/**
 * Project card (F-01): room list with per-room totals and the project
 * total; room create, delete with confirmation; project rename, duplicate
 * and cascade delete.
 */

import { useCallback, useEffect, useState } from "react";
import { t } from "../../i18n";
import { db, type ProjectRecord, type RoomRecord } from "../../data/db";
import {
  duplicateProject,
  loadPriceMap,
  loadProjectData,
  renameProject,
  setProjectStatus,
  trashProject,
  trashRoom,
  uuid,
} from "../../data/repo";
import { applyRoomTemplate, listRoomTemplates, type RoomTemplateSummary } from "../../data/templates";
import { regionProfile } from "../../data/regions";
import { areaDisplay, estimateFromRecords, projectTaxSpec, computeRoomSummary } from "../model/workflow";
import { formatProjectMoney } from "../model/format";
import { BackBar, BottomNav, BuyLink, Button, ConfirmDialog, NumField, SaveStatusBadge, Toggle } from "../components";
import { DEMO_LIMITS, isDemoMode } from "../../demo";
import type { MinorUnit } from "../../core/money";
import type { TaxMode } from "../../core/tax";
import type { SaveStatus } from "../components";

interface RoomRow {
  room: RoomRecord;
  totalMinor: MinorUnit;
  /** Checklist item: dimensions entered and at least one work saved. */
  filled: boolean;
  /** Geometry + estimate warnings still unresolved (GEO, N-04, tax). */
  warningCount: number;
}

export function ProjectScreen({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [taxStatus, setTaxStatus] = useState<SaveStatus>("idle");
  const [taxRateDraft, setTaxRateDraft] = useState<string>("");
  const [rows, setRows] = useState<RoomRow[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");
  const [warningsAccepted, setWarningsAccepted] = useState(false);
  // Stage 2: the tax-rate confirmation goes through the shared ConfirmDialog.
  const [pendingTaxRate, setPendingTaxRate] = useState<string | null>(null);
  // v4 stage 4: room templates available to apply to this project.
  const [templates, setTemplates] = useState<RoomTemplateSummary[]>([]);
  const [pendingTemplate, setPendingTemplate] = useState<RoomTemplateSummary | null>(null);
  const [templateApplied, setTemplateApplied] = useState(false);
  // v5 stage 1: the demo caps rooms — a creation attempt past the cap opens the upsell dialog.
  const [demoLimit, setDemoLimit] = useState(false);

  // The effect re-runs whenever refresh changes — refresh itself depends only
  // on projectId, so this stays equivalent to the old [projectId] trigger
  // without disabling exhaustive-deps.
  const refresh = useCallback(async (): Promise<void> => {
    const prices = await loadPriceMap();
    const data = await loadProjectData(projectId);
    if (!data) {
      setMissing(true);
      return;
    }
    const tax = projectTaxSpec(data.project);
    const roomRows: RoomRow[] = data.rooms.map((room) => {
      let total: MinorUnit = 0n;
      let workCount = 0;
      let warningCount = 0;
      const geometry = computeRoomSummary(room, data.project.unitSystem);
      warningCount += geometry.warnings.length;
      for (const work of data.works) {
        if (work.roomUuids[0] !== room.uuid) continue;
        workCount += 1;
        const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices, tax);
        total += estimate.summary.totalMinor ?? estimate.summary.docNetMinor ?? estimate.summary.knownPartMinor;
        warningCount += estimate.base.warnings.length + estimate.base.errors.length;
      }
      return { room, totalMinor: total, filled: geometry.floorM2.n > 0n && workCount > 0, warningCount };
    });
    setProject(data.project);
    setTaxRateDraft(data.project.taxRatePct ?? "");
    setWarningsAccepted(false);
    setRows(roomRows);
    setTemplates(await listRoomTemplates());
  }, [projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (missing) {
    return (
      <main className="app">
        <h1>{t("notfound.title")}</h1>
        <p>{t("notfound.hint")}</p>
        <a href="#/">{t("nav.back")}</a>
      </main>
    );
  }
  if (project === null || rows === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
      </main>
    );
  }

  const projectTotal = rows.reduce((acc, row) => acc + row.totalMinor, 0n);
  const metric = project.unitSystem === "metric";
  const profile = regionProfile(project.region);
  const currentTaxRatePct = project.taxRatePct;

  // Confirmation checklist (v2): rooms filled, warnings resolved or
  // consciously accepted. Only then can the estimate leave PRELIMINARY.
  const pendingRooms = rows.filter((row) => !row.filled).length;
  const warningCount = rows.reduce((acc, row) => acc + row.warningCount, 0);
  const warningsResolved = warningCount === 0 || warningsAccepted;
  const confirmed = project.status === "CONFIRMED";

  /** Persists a tax field on the project snapshot (§6.2: never auto-derived). */
  async function saveTax(patch: Partial<Pick<ProjectRecord, "taxMode" | "taxRatePct">>): Promise<void> {
    await db.transaction("rw", db.projects, async () => {
      const record = await db.projects.get(projectId);
      if (!record) throw new Error(`project not found: ${projectId}`);
      await db.projects.put({ ...record, ...patch, rev: record.rev + 1, updatedAt: new Date().toISOString() });
    });
    setTaxStatus("saved");
    await refresh();
  }

  function changeTaxMode(mode: TaxMode): void {
    setTaxStatus("saving");
    const rate = mode === "NONE" ? null : (currentTaxRatePct ?? (profile.defaultTaxRatePct !== null ? String(profile.defaultTaxRatePct) : null));
    void saveTax({ taxMode: mode, taxRatePct: rate }).catch(() => setTaxStatus("error"));
  }

  function changeTaxRate(raw: string): void {
    const value = raw.trim();
    if (value === "") {
      setTaxStatus("saving");
      void saveTax({ taxRatePct: null }).catch(() => setTaxStatus("error"));
      return;
    }
    // §6.2: the user confirms (or edits) the rate before it applies —
    // via the shared ConfirmDialog (no browser window.confirm).
    setPendingTaxRate(value);
  }

  async function addRoom(): Promise<void> {
    if (!roomCreationAllowed()) return;
    const existing = await db.rooms.where("projectUuid").equals(projectId).toArray();
    const room: RoomRecord = metric
      ? {
          uuid: uuid(),
          projectUuid: projectId,
          rev: 0,
          name: `${t("room.name")} ${existing.length + 1}`,
          order: existing.length,
          lengthFt: "",
          widthFt: "",
          heightFt: "",
          lengthM: "5",
          widthM: "4",
          heightM: "2.7",
          panoramicWalls: [],
          openingGroups: [],
          comment: null,
        }
      : {
          uuid: uuid(),
          projectUuid: projectId,
          rev: 0,
          name: `${t("room.name")} ${existing.length + 1}`,
          order: existing.length,
          lengthFt: "12",
          widthFt: "10",
          heightFt: "8",
          panoramicWalls: [],
          openingGroups: [],
          comment: null,
        };
    await db.rooms.put(room);
    location.hash = `#/project/${projectId}/room/${room.uuid}`;
  }

  /**
   * v5.1: the demo also caps duplication — the same upsell dialog as creation
   * (a duplicated project would exceed the cap like a new one would).
   */
  async function duplicateAllowed(): Promise<boolean> {
    if (!isDemoMode()) return true;
    if ((await db.projects.count()) >= DEMO_LIMITS.maxProjects) {
      setDemoLimit(true);
      return false;
    }
    return true;
  }

  /** v5: true when room creation may proceed; in the demo past the cap, opens the upsell dialog. */
  function roomCreationAllowed(): boolean {
    if (!isDemoMode() || rows === null) return true;
    if (rows.length >= DEMO_LIMITS.maxRoomsPerProject) {
      setDemoLimit(true);
      return false;
    }
    return true;
  }

  async function deleteRoom(roomUuid: string): Promise<void> {
    // v3: soft delete — the room and its works move to the trash and stay
    // restorable from Settings → Trash.
    await trashRoom(projectId, roomUuid);
    setConfirmDeleteRoom(null);
    await refresh();
  }

  /** Applies a template through the confirmed flow; navigates to the new room. */
  function applyTemplate(template: RoomTemplateSummary): void {
    if (!roomCreationAllowed()) return;
    setPendingTemplate(template);
  }

  async function confirmApplyTemplate(): Promise<void> {
    if (pendingTemplate === null || project === null) return;
    const existing = await db.rooms.where("projectUuid").equals(projectId).toArray();
    const newRoomUuid = await applyRoomTemplate(
      pendingTemplate.uuid,
      projectId,
      existing.length,
      `${pendingTemplate.name}`,
      project.unitSystem,
    );
    setPendingTemplate(null);
    setTemplateApplied(true);
    location.hash = `#/project/${projectId}/room/${newRoomUuid}`;
  }
  return (
    <main className="app">
      <BackBar title={project.name} backHref="#/" />
      <h1>
        {project.name}{' '}
        <span className={`save-badge save-${confirmed ? "saved" : "idle"}`}>
          {t(confirmed ? "project.status.confirmed" : "project.status.preliminary")}
        </span>
      </h1>
      <p className="muted">
        {t("currency.label")}: {project.currency} · {project.region} · {metric ? "metric" : "imperial"}
      </p>

      {renaming ? (
        <div className="row-actions">
          <input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} aria-label={t("common.rename")} />
          <Button
            onClick={() => {
              void renameProject(projectId, renameValue.trim()).then(() => {
                setRenaming(false);
                void refresh();
              });
            }}
          >
            {t("common.save")}
          </Button>
          <Button kind="secondary" onClick={() => setRenaming(false)}>
            {t("common.cancel")}
          </Button>
        </div>
      ) : (
        <div className="row-actions">
          <Button
            kind="secondary"
            onClick={() => {
              setRenaming(true);
              setRenameValue(project.name);
            }}
          >
            {t("common.rename")}
          </Button>
          <Button
            kind="secondary"
            onClick={() => {
              void duplicateAllowed().then((allowed) => {
                if (!allowed) return;
                void duplicateProject(projectId, `${project.name} (copy)`).then(() => {
                  location.hash = "#/";
                });
              });
            }}
          >
            {t("common.duplicate")}
          </Button>
          {confirmDelete ? (
            <>
              <span className="confirm-text">{t("projects.moveToTrashConfirm")}</span>
              <Button
                kind="danger"
                onClick={() => {
                  void trashProject(projectId).then(() => {
                    location.hash = "#/";
                  });
                }}
              >
                {t("common.confirm")}
              </Button>
              <Button kind="secondary" onClick={() => setConfirmDelete(false)}>
                {t("common.cancel")}
              </Button>
            </>
          ) : (
            <Button kind="danger" onClick={() => setConfirmDelete(true)}>
              {t("common.delete")}
            </Button>
          )}
        </div>
      )}

      <h2>{t("project.roomsTitle")}</h2>
      {rows.length === 0 && <div className="empty">{t("project.emptyRooms")}</div>}
      {rows.map(({ room, totalMinor }) => (
        <article key={room.uuid} className="card">
          <a className="card-link" href={`#/project/${projectId}/room/${room.uuid}`}>
            <strong>{room.name}</strong>
            <span className="muted">
              {metric
                ? `${room.lengthM ?? "—"} × ${room.widthM ?? "—"} × ${room.heightM ?? "—"} m`
                : `${room.lengthFt} × ${room.widthFt} × ${room.heightFt} ft`}
            </span>
            <span className="muted">
              {t("geo.floor")}: {areaDisplay(computeRoomSummary(room, project.unitSystem).floorM2, project.unitSystem)} {metric ? t("unit.m2") : t("unit.sqft")}
            </span>
            <span className="total">
              {t("project.roomTotal")}: {formatProjectMoney(totalMinor, project.currency, project.formatLocale)}
            </span>
          </a>
          <div className="row-actions">
            <a className="btn btn-secondary" href={`#/project/${projectId}/room/${room.uuid}/result`}>
              {t("result.title")}
            </a>
            {confirmDeleteRoom === room.uuid ? (
              <>
                <span className="confirm-text">{t("project.deleteRoomConfirm")}</span>
                <Button kind="danger" onClick={() => void deleteRoom(room.uuid)}>
                  {t("common.confirm")}
                </Button>
                <Button kind="secondary" onClick={() => setConfirmDeleteRoom(null)}>
                  {t("common.cancel")}
                </Button>
              </>
            ) : (
              <Button kind="danger" onClick={() => setConfirmDeleteRoom(room.uuid)}>
                {t("common.delete")}
              </Button>
            )}
          </div>
        </article>
      ))}

      <h2>{t("project.confirmTitle")}</h2>
      <section className="card">
        {confirmed ? (
          <p className="muted">{t("project.confirmedNote")}</p>
        ) : (
          <>
            <p className="muted">{t("project.confirmHint")}</p>
            <ul className="why-steps">
              <li>
                <span className="why-op">{pendingRooms === 0 ? "✓" : "⚠"}</span>
                <span className="why-detail">
                  {pendingRooms === 0
                    ? t("project.confirmChecklistRoomsOk")
                    : t("project.confirmChecklistRoomsPending", { count: pendingRooms })}
                </span>
              </li>
              <li>
                <span className="why-op">{warningsResolved ? "✓" : "⚠"}</span>
                <span className="why-detail">
                  {warningCount === 0
                    ? t("project.confirmChecklistWarningsOk")
                    : t("project.confirmChecklistWarningsPending", { count: warningCount })}
                </span>
              </li>
            </ul>
            {warningCount > 0 && (
              <Toggle
                label={t("project.confirmAcceptWarnings")}
                checked={warningsAccepted}
                onChange={setWarningsAccepted}
              />
            )}
            <Button
              disabled={pendingRooms > 0 || !warningsResolved}
              onClick={() => {
                void setProjectStatus(projectId, "CONFIRMED").then(() => refresh());
              }}
            >
              {t("project.confirmAction")}
            </Button>
          </>
        )}
      </section>

      <h2>{t("tax.title")}</h2>
      <section className="card">
        <h3>
          {t(`tax.${project.taxType}`)} <SaveStatusBadge status={taxStatus} />
        </h3>
        <label className="field">
          <span className="field-label">{t("tax.mode")}</span>
          <select value={project.taxMode} onChange={(e) => changeTaxMode(e.target.value as TaxMode)}>
            {profile.allowedTaxModes.map((mode) => (
              <option key={mode} value={mode}>
                {t(`tax.${mode}`)}
              </option>
            ))}
          </select>
        </label>
        {project.taxMode !== "NONE" && (
          <div>
            <NumField label={t("tax.rate")} value={taxRateDraft} onChange={(v) => setTaxRateDraft(v)} maxDecimals={2} />
            <Button kind="secondary" onClick={() => changeTaxRate(taxRateDraft)}>
              {t("common.save")}
            </Button>
            {project.taxRatePct === null && <p className="warning">{t("tax.rateMissing")}</p>}
          </div>
        )}
        {project.taxMode === "INCLUSIVE" && <p className="muted">{t("tax.includedNote")}</p>}
      </section>

      <Button onClick={() => void addRoom()}>{t("project.addRoom")}</Button>

      <h2>{t("templates.title")}</h2>
      {templates.length === 0 && <div className="empty">{t("templates.empty")}</div>}
      {templates.map((template) => (
        <article key={template.uuid} className="card">
          <strong>{template.name}</strong>
          <span className="muted">
            {t("templates.works", { count: template.workCount })} · {template.unitSystem}
          </span>
          <div className="row-actions">
            <Button kind="secondary" onClick={() => applyTemplate(template)}>
              {t("templates.apply")}
            </Button>
          </div>
        </article>
      ))}
      {templateApplied && (
        <p className="muted" role="status">
          {t("templates.applied")}
        </p>
      )}

      {/* The project total recomputes on every room change — announced politely. */}
      <p className="total project-total" aria-live="polite">
        {t("project.projectTotal")}: {formatProjectMoney(projectTotal, project.currency, project.formatLocale)}
      </p>
      <a className="btn btn-secondary" href={`#/project/${projectId}/pdf`}>
        {t("pdf.open")}
      </a>
      <a className="btn btn-secondary" href={`#/project/${projectId}/purchases`}>
        {t("procurement.title")}
      </a>
      {pendingTaxRate !== null && (
        <ConfirmDialog
          message={t("tax.rateConfirm", { rate: pendingTaxRate })}
          onConfirm={() => {
            setPendingTaxRate(null);
            setTaxStatus("saving");
            void saveTax({ taxRatePct: pendingTaxRate }).catch(() => setTaxStatus("error"));
          }}
          onCancel={() => {
            setPendingTaxRate(null);
            setTaxRateDraft(currentTaxRatePct ?? "");
            setTaxStatus("idle");
          }}
        />
      )}
      {pendingTemplate !== null && (
        <ConfirmDialog
          message={t("templates.applyConfirm")}
          onConfirm={() => {
            void confirmApplyTemplate().catch(() => setPendingTemplate(null));
          }}
          onCancel={() => setPendingTemplate(null)}
        />
      )}
      {demoLimit && (
        <ConfirmDialog
          message={t("demo.dialog")}
          confirmLabel={t("common.close")}
          cancel={false}
          onConfirm={() => setDemoLimit(false)}
          onCancel={() => setDemoLimit(false)}
        >
          <BuyLink label={t("demo.buy")} />
        </ConfirmDialog>
      )}
      <BottomNav current="projects" />
    </main>
  );
}
