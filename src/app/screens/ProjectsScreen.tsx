/**
 * "My projects" (F-01): list with totals, create, rename, duplicate with
 * fresh IDs, delete with a cascade confirmation.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { db, type ProjectRecord } from "../../data/db";
import { createProject, duplicateProject, loadLastBackupExportAt, loadPriceMap, renameProject, trashProject } from "../../data/repo";
import { backupReminderOverdue, daysSinceExport } from "../../data/backup";
import { estimateFromRecords } from "../model/workflow";
import { formatProjectMoney } from "../model/format";
import { DEMO_LIMITS, isDemoMode } from "../../demo";
import { BottomNav, BuyLink, ConfirmDialog, Button, QuickEstimateButton } from "../components";

interface ProjectRow {
  project: ProjectRecord;
  roomCount: number;
  totalMinor: bigint | null;
  unevaluated: boolean;
}

export function ProjectsScreen() {
  const [rows, setRows] = useState<ProjectRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  /** Full days since the last backup export; undefined while loading, null when never exported. */
  const [backupDays, setBackupDays] = useState<number | null | undefined>(undefined);
  // v7 stage A: the backup reminder only makes sense once at least one
  // estimate exists — a brand-new install has nothing to back up yet.
  const [hasAnyEstimate, setHasAnyEstimate] = useState(false);
  // v5 stage 1: the demo caps projects — a creation attempt past the cap opens the upsell dialog.
  const [demoLimit, setDemoLimit] = useState(false);

  async function refresh(): Promise<void> {
    const prices = await loadPriceMap();
    const projects = (await db.projects.toArray()).filter((project) => project.deletedAt === undefined);
    // v7 stage A: the backup reminder is gated on data existing — with no
    // live projects there is nothing to back up yet.
    setHasAnyEstimate(projects.length > 0);
    const data = await Promise.all(
      projects.map(async (project) => {
        // Trash records are invisible everywhere (v3).
        const rooms = (await db.rooms.where("projectUuid").equals(project.uuid).toArray()).filter(
          (room) => room.deletedAt === undefined,
        );
        const works = (await db.works.where("projectUuid").equals(project.uuid).toArray()).filter(
          (work) => work.deletedAt === undefined,
        );
        const roomByUuid = new Map(rooms.map((r) => [r.uuid, r]));
        let total: bigint | null = 0n;
        let unevaluated = false;
        for (const work of works) {
          const room = roomByUuid.get(work.roomUuids[0] ?? "");
          if (!room) continue;
          const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices);
          if (estimate.summary.docNetMinor === null) unevaluated = true;
          total = (total ?? 0n) + (estimate.summary.docNetMinor ?? estimate.summary.knownPartMinor);
        }
        return { project, roomCount: rooms.length, totalMinor: total, unevaluated };
      }),
    );
    setRows(data);
  }

  useEffect(() => {
    void refresh();
    void loadLastBackupExportAt().then((lastExport) => setBackupDays(daysSinceExport(lastExport, new Date())));
  }, []);

  async function handleCreate(): Promise<void> {
    if (name.trim() === "") return;
    await createProject(name.trim(), address.trim() === "" ? null : address.trim());
    setName("");
    setAddress("");
    setCreating(false);
    await refresh();
  }

  /** v5: true when creation may proceed; in the demo past the cap, opens the upsell dialog. */
  function creationAllowed(): boolean {
    if (!isDemoMode() || rows === null) return true;
    if (rows.length >= DEMO_LIMITS.maxProjects) {
      setDemoLimit(true);
      return false;
    }
    return true;
  }

  if (rows === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
        <div className="skeleton" />
      </main>
    );
  }

  return (
    <main className="app">
      <h1>{t("app.title")}</h1>
      <p>{t("app.subtitle")}</p>

      {/* v7 stage A: the first-minute action — one tap creates the localized
          "Estimate <date>" project with its first room and opens the room
          input; in the demo past the cap it opens the existing upsell. */}
      <QuickEstimateButton />

      <h2>{t("projects.title")}</h2>

      {backupDays !== undefined && hasAnyEstimate && backupReminderOverdue(backupDays) && (
        <p className="warning" role="status">
          {backupDays === null ? t("backup.reminderNever") : t("backup.reminder", { count: backupDays })}
        </p>
      )}

      {rows.length === 0 && (
        <div className="empty">
          <p className="empty-title">{t("projects.empty")}</p>
          <p>{t("projects.emptyHint")}</p>
        </div>
      )}

      {rows.map(({ project, roomCount, totalMinor, unevaluated }) => (
        <article key={project.uuid} className="card">
          <a className="card-link" href={`#/project/${project.uuid}`}>
            <strong>{project.name}</strong>
            {project.address && <span className="muted">{project.address}</span>}
            <span className="muted">{t("projects.rooms", { count: roomCount })}</span>
            <span className="total">
              {t("projects.total")}: {formatProjectMoney(totalMinor, project.currency, project.formatLocale)}
              {unevaluated ? " *" : ""}
            </span>
            <span className="muted">
              {t("currency.label")}: {project.currency} · {project.region}
            </span>
            <span className="muted">
              {t(project.status === "CONFIRMED" ? "project.status.confirmed" : "project.status.preliminary")}
            </span>
          </a>
          {renaming === project.uuid ? (
            <div className="row-actions">
              <input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} aria-label={t("common.rename")} />
              <Button
                onClick={() => {
                  void renameProject(project.uuid, renameValue.trim()).then(() => {
                    setRenaming(null);
                    void refresh();
                  });
                }}
              >
                {t("common.save")}
              </Button>
              <Button kind="secondary" onClick={() => setRenaming(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          ) : confirmDelete === project.uuid ? (
            <div className="row-actions">
              <span className="confirm-text">{t("projects.moveToTrashConfirm")}</span>
              <Button
                kind="danger"
                onClick={() => {
                  void trashProject(project.uuid).then(() => {
                    setConfirmDelete(null);
                    void refresh();
                  });
                }}
              >
                {t("common.confirm")}
              </Button>
              <Button kind="secondary" onClick={() => setConfirmDelete(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          ) : (
            <div className="row-actions">
              <Button
                kind="secondary"
                onClick={() => {
                  setRenaming(project.uuid);
                  setRenameValue(project.name);
                }}
              >
                {t("common.rename")}
              </Button>
              <Button
                kind="secondary"
                onClick={() => {
                  if (!creationAllowed()) return;
                  void duplicateProject(project.uuid, `${project.name} (copy)`).then(() => refresh());
                }}
              >
                {t("common.duplicate")}
              </Button>
              <Button kind="danger" onClick={() => setConfirmDelete(project.uuid)}>
                {t("common.delete")}
              </Button>
            </div>
          )}
        </article>
      ))}

      {creating ? (
        <div className="card">
          <h3>{t("projects.new")}</h3>
          <label className="field">
            <span className="field-label">{t("projects.title")}</span>
            <input value={name} placeholder={t("projects.namePlaceholder")} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">{t("projects.address")}</span>
            <input value={address} placeholder={t("projects.addressPlaceholder")} onChange={(e) => setAddress(e.target.value)} />
          </label>
          <div className="row-actions">
            <Button onClick={() => void handleCreate()} disabled={name.trim() === ""}>
              {t("projects.create")}
            </Button>
            <Button kind="secondary" onClick={() => setCreating(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        <Button
          onClick={() => {
            if (creationAllowed()) setCreating(true);
          }}
        >
          {t("projects.new")}
        </Button>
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
