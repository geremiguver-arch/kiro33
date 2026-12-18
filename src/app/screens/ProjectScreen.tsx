/**
 * Project card (F-01): room list with per-room totals and the project
 * total; room create, delete with confirmation; project rename, duplicate
 * and cascade delete.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n/en-US";
import { db, type ProjectRecord, type RoomRecord } from "../../data/db";
import {
  deleteProjectCascade,
  duplicateProject,
  loadPriceMap,
  loadProjectData,
  renameProject,
  uuid,
} from "../../data/repo";
import { regionProfile } from "../../data/regions";
import { areaDisplay, estimateFromRecords, projectTaxSpec, computeRoomSummary } from "../model/workflow";
import { formatProjectMoney } from "../model/format";
import { BackBar, BottomNav, Button, NumField, SaveStatusBadge } from "../components";
import type { MinorUnit } from "../../core/money";
import type { TaxMode } from "../../core/tax";
import type { SaveStatus } from "../components";

interface RoomRow {
  room: RoomRecord;
  totalMinor: MinorUnit;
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

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  async function refresh(): Promise<void> {
    const prices = await loadPriceMap();
    const data = await loadProjectData(projectId);
    if (!data) {
      setMissing(true);
      return;
    }
    const tax = projectTaxSpec(data.project);
    const roomRows: RoomRow[] = data.rooms.map((room) => {
      let total: MinorUnit = 0n;
      for (const work of data.works) {
        if (work.roomUuids[0] !== room.uuid) continue;
        const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices, tax);
        total += estimate.summary.totalMinor ?? estimate.summary.docNetMinor ?? estimate.summary.knownPartMinor;
      }
      return { room, totalMinor: total };
    });
    setProject(data.project);
    setTaxRateDraft(data.project.taxRatePct ?? "");
    setRows(roomRows);
  }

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
    // §6.2: the user confirms (or edits) the rate before it applies.
    if (!window.confirm(t("tax.rateConfirm", { rate: value }))) {
      setTaxRateDraft(currentTaxRatePct ?? "");
      setTaxStatus("idle");
      return;
    }
    setTaxStatus("saving");
    void saveTax({ taxRatePct: value }).catch(() => setTaxStatus("error"));
  }

  async function addRoom(): Promise<void> {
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

  async function deleteRoom(roomUuid: string): Promise<void> {
    const works = await db.works.where("roomUuids").equals(roomUuid).toArray();
    // One transaction: a room and its works are never left half-deleted (§10).
    await db.transaction("rw", db.rooms, db.works, async () => {
      await db.rooms.delete(roomUuid);
      await db.works.bulkDelete(works.map((w) => w.uuid));
    });
    setConfirmDeleteRoom(null);
    await refresh();
  }

  return (
    <main className="app">
      <BackBar title={project.name} backHref="#/" />
      <h1>{project.name}</h1>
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
              void duplicateProject(projectId, `${project.name} (copy)`).then(() => {
                location.hash = "#/";
              });
            }}
          >
            {t("common.duplicate")}
          </Button>
          {confirmDelete ? (
            <>
              <span className="confirm-text">{t("projects.deleteConfirm")}</span>
              <Button
                kind="danger"
                onClick={() => {
                  void deleteProjectCascade(projectId).then(() => {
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
      <p className="total project-total">
        {t("project.projectTotal")}: {formatProjectMoney(projectTotal, project.currency, project.formatLocale)}
      </p>
      <a className="btn btn-secondary" href={`#/project/${projectId}/pdf`}>
        {t("pdf.open")}
      </a>
      <BottomNav current="projects" />
    </main>
  );
}
