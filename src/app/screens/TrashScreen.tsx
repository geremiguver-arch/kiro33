/**
 * Trash (v3 stage 1, data safety): soft-deleted projects and rooms with
 * restore, delete-forever and the 30-day auto-purge. Opening the screen
 * sweeps expired items first, so the list always shows what is really kept.
 */

import { useEffect, useState } from "react";
import { t, getUiLocale } from "../../i18n";
import { deleteProjectCascade, deleteRoomForever, listTrash, markSeen, purgeExpiredTrash, restoreProject, restoreRoom, TRASH_RETENTION_DAYS, type TrashEntry } from "../../data/repo";
import { formatDate } from "../model/format";
import { BackBar, BottomNav, Button } from "../components";

function daysBetween(iso: string, now: Date): number {
  return Math.floor((now.getTime() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000));
}

export function TrashScreen() {
  const [entries, setEntries] = useState<TrashEntry[] | null>(null);
  const [purged, setPurged] = useState<number | null>(null);
  const [confirmForever, setConfirmForever] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      // Clock watermark first (v4): the sweep must see the observed instant
      // before it runs, so a backward clock jump is always detected.
      await markSeen();
      // Auto-clean on open (v3): expired items are removed before listing.
      try {
        const removed = await purgeExpiredTrash();
        setPurged(removed > 0 ? removed : null);
      } catch {
        // A failed sweep keeps items in the trash — the safe direction.
      }
      setEntries(await listTrash());
    })();
  }, []);

  async function refresh(): Promise<void> {
    setEntries(await listTrash());
  }

  async function restore(entry: TrashEntry): Promise<void> {
    setBusy(true);
    try {
      if (entry.kind === "project") await restoreProject(entry.uuid);
      else if (entry.projectUuid !== null) await restoreRoom(entry.projectUuid, entry.uuid);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  async function deleteForever(entry: TrashEntry): Promise<void> {
    setBusy(true);
    try {
      if (entry.kind === "project") await deleteProjectCascade(entry.uuid);
      else if (entry.projectUuid !== null) await deleteRoomForever(entry.projectUuid, entry.uuid);
      setConfirmForever(null);
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  if (entries === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
      </main>
    );
  }

  const now = new Date();

  return (
    <main className="app">
      <BackBar title={t("trash.title")} backHref="#/settings" />
      <h1>{t("trash.title")}</h1>
      <p className="muted">{t("trash.hint", { days: TRASH_RETENTION_DAYS })}</p>
      {purged !== null && (
        <p className="muted" role="status">
          {t("trash.purged", { count: purged, days: TRASH_RETENTION_DAYS })}
        </p>
      )}

      {entries.length === 0 && (
        <div className="empty">
          <p className="empty-title">{t("trash.empty")}</p>
        </div>
      )}

      {entries.map((entry) => (
        <article key={`${entry.kind}-${entry.uuid}`} className="card">
          <strong>{entry.name}</strong>
          <span className="muted">{entry.kind === "project" ? t("trash.projectKind") : t("trash.roomKind")}</span>
          <span className="muted">{t("trash.deletedOn", { date: formatDate(entry.deletedAt, getUiLocale()) })}</span>
          <span className="muted">{t("trash.expiresIn", { count: Math.max(0, TRASH_RETENTION_DAYS - daysBetween(entry.deletedAt, now)) })}</span>
          {confirmForever === `${entry.kind}-${entry.uuid}` ? (
            <div className="row-actions">
              <span className="confirm-text">{t("trash.confirmDeleteForever")}</span>
              <Button kind="danger" disabled={busy} onClick={() => void deleteForever(entry)}>
                {t("common.confirm")}
              </Button>
              <Button kind="secondary" onClick={() => setConfirmForever(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          ) : (
            <div className="row-actions">
              <Button disabled={busy} onClick={() => void restore(entry)}>
                {t("trash.restore")}
              </Button>
              <Button kind="danger" disabled={busy} onClick={() => setConfirmForever(`${entry.kind}-${entry.uuid}`)}>
                {t("trash.deleteForever")}
              </Button>
            </div>
          )}
        </article>
      ))}

      <BottomNav current="settings" />
    </main>
  );
}
