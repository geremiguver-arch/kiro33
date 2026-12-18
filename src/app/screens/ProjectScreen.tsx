/**
 * Project card (F-01): room list with per-room totals and the project
 * total; room create, delete with confirmation; project rename, duplicate
 * and cascade delete.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n/en-US";
import { db, type RoomRecord } from "../../data/db";
import {
  deleteProjectCascade,
  duplicateProject,
  loadPriceMap,
  loadProjectData,
  renameProject,
  uuid,
} from "../../data/repo";
import { areaFt2Display, estimateFromRecords, formatMinor, computeRoomSummary } from "../model/workflow";
import { BackBar, BottomNav, Button } from "../components";
import type { MinorUnit } from "../../core/money";

interface RoomRow {
  room: RoomRecord;
  totalMinor: MinorUnit;
}

export function ProjectScreen({ projectId }: { projectId: string }) {
  const [projectName, setProjectName] = useState<string | null>(null);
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
    const roomRows: RoomRow[] = data.rooms.map((room) => {
      let total: MinorUnit = 0n;
      for (const work of data.works) {
        if (work.roomUuids[0] !== room.uuid) continue;
        const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices);
        total += estimate.summary.docNetMinor ?? estimate.summary.knownPartMinor;
      }
      return { room, totalMinor: total };
    });
    setProjectName(data.project.name);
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
  if (projectName === null || rows === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
      </main>
    );
  }

  const projectTotal = rows.reduce((acc, row) => acc + row.totalMinor, 0n);

  async function addRoom(): Promise<void> {
    const existing = await db.rooms.where("projectUuid").equals(projectId).toArray();
    const room: RoomRecord = {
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
      <BackBar title={projectName} backHref="#/" />
      <h1>{projectName}</h1>

      {renaming ? (
        <div className="row-actions">
          <input value={renameValue} onChange={(e) => setRenameValue(e.target.value)} aria-label={t("common.rename")} />
          <Button
            onClick={() => {
              void renameProject(projectId, renameValue.trim()).then(() => {
                setRenaming(false);
                setProjectName(renameValue.trim());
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
              setRenameValue(projectName);
            }}
          >
            {t("common.rename")}
          </Button>
          <Button
            kind="secondary"
            onClick={() => {
              void duplicateProject(projectId, `${projectName} (copy)`).then(() => {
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
              {room.lengthFt} × {room.widthFt} × {room.heightFt} ft
            </span>
            <span className="muted">
              {t("geo.floor")}: {areaFt2Display(computeRoomSummary(room).floorM2)} {t("unit.sqft")}
            </span>
            <span className="total">
              {t("project.roomTotal")}: {formatMinor(totalMinor)}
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

      <Button onClick={() => void addRoom()}>{t("project.addRoom")}</Button>
      <p className="total project-total">
        {t("project.projectTotal")}: {formatMinor(projectTotal)}
      </p>
      <a className="btn btn-secondary" href={`#/project/${projectId}/pdf`}>
        {t("pdf.open")}
      </a>
      <BottomNav current="projects" />
    </main>
  );
}
