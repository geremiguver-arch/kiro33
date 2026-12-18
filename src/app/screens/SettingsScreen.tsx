/**
 * Settings (F-09 scope for the MVP): the contractor profile used on the
 * estimate document, the fixed US region, backup export/import (§9.3) and
 * the offline-readiness status (§9.1).
 */

import { useEffect, useRef, useState } from "react";
import { version as appVersion } from "../../../package.json";
import { t, setUiLocale } from "../../i18n";
import {
  loadAppSettings,
  loadProfile,
  saveAppSettings,
  saveProfile,
  type AppSettingsData,
  type ContractorProfileData,
} from "../../data/repo";
import { REGION_IDS, REGION_REGISTRY, UI_LANGUAGES } from "../../data/regions";
import {
  BackupError,
  backupBytes,
  exportBackup,
  importBackup,
  importBackupAdditive,
  MAX_BACKUP_FILE_BYTES,
  parseBackupJson,
  previewBackup,
  type BackupFile,
  type BackupIntegrityIssueKind,
  type BackupPreview,
} from "../../data/backup";
import { downloadJson } from "../share";
import { applyUpdate, offlineReadiness, onPrecacheComplete, onUpdateAvailable, type OfflineReadiness } from "../pwa";
import { BottomNav, Button, SaveStatusBadge, TextField, type SaveStatus } from "../components";

const READINESS_KEYS: Record<OfflineReadiness, "settings.offlineReady" | "settings.offlinePreparing" | "settings.offlineUnsupported"> = {
  ready: "settings.offlineReady",
  preparing: "settings.offlinePreparing",
  unsupported: "settings.offlineUnsupported",
};

/** Maps an integrity issue to its localized message; counts come with the issue. */
const ISSUE_KEYS: Record<BackupIntegrityIssueKind, "backup.issueOrphanRooms" | "backup.issueOrphanWorks" | "backup.issueDuplicateIds"> = {
  ORPHAN_ROOM: "backup.issueOrphanRooms",
  ORPHAN_WORK: "backup.issueOrphanWorks",
  DUPLICATE_ID: "backup.issueDuplicateIds",
};

/** Maps a backup failure to a localized, actionable message (never the raw code). */
function backupErrorNote(error: unknown): string {
  if (!(error instanceof BackupError)) return t("backup.errorInvalid");
  switch (error.code) {
    case "SCHEMA_TOO_NEW":
      return t("backup.errorTooNew");
    case "DB_TOO_NEW":
      return t("backup.errorDbTooNew");
    case "FILE_TOO_LARGE":
      return t("backup.errorTooLarge");
    case "INVALID_REFERENCES":
      return t("backup.integrityBad");
    default:
      return t("backup.errorInvalid");
  }
}

export function SettingsScreen() {
  const [profile, setProfile] = useState<ContractorProfileData | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettingsData | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [settingsStatus, setSettingsStatus] = useState<SaveStatus>("idle");
  const [online, setOnline] = useState(navigator.onLine);
  const [readiness, setReadiness] = useState<OfflineReadiness | null>(null);
  const [updateReady, setUpdateReady] = useState(false);
  const [backupNote, setBackupNote] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<{ backup: BackupFile; info: BackupPreview } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadProfile().then(setProfile);
    void loadAppSettings().then(setAppSettings);
    void offlineReadiness().then(setReadiness);
    // OFF-01: the indicator flips to ready as soon as the worker finishes
    // precaching, without waiting for the next visit.
    const offPrecache = onPrecacheComplete(() => setReadiness("ready"));
    const offUpdate = onUpdateAvailable(() => setUpdateReady(true));
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      offPrecache();
      offUpdate();
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (profile === null || appSettings === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
      </main>
    );
  }

  async function save(): Promise<void> {
    if (profile === null) return;
    setStatus("saving");
    try {
      await saveProfile(profile);
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  async function saveApp(): Promise<void> {
    if (appSettings === null) return;
    setSettingsStatus("saving");
    try {
      await saveAppSettings(appSettings);
      setSettingsStatus("saved");
    } catch {
      setSettingsStatus("error");
    }
  }

  function exportBackupFile(): void {
    void (async () => {
      const backup = await exportBackup();
      downloadJson(backupBytes(backup), `smetamaster-backup-${backup.exportedAt.slice(0, 10)}.json`);
      setBackupNote(t("pdf.downloaded"));
    })();
  }

  async function openBackupPreview(file: File): Promise<void> {
    setBackupNote(null);
    try {
      if (file.size > MAX_BACKUP_FILE_BYTES) throw new BackupError("FILE_TOO_LARGE", `file is ${file.size} bytes`);
      const backup = parseBackupJson(await file.text());
      setPreview({ backup, info: previewBackup(backup) });
    } catch (error) {
      setBackupNote(backupErrorNote(error));
    }
  }

  async function importCopies(): Promise<void> {
    if (preview === null) return;
    // Explicit confirmation (§9.3): the user must see that COPIES are created.
    if (!window.confirm(t("backup.confirmAdd", { projects: preview.info.projectCount }))) {
      setBackupNote(t("pdf.cancelled"));
      return;
    }
    setImporting(true);
    try {
      const result = await importBackupAdditive(preview.backup);
      setBackupNote(t("backup.added", { projects: result.projectCount, rooms: result.roomCount, works: result.workCount }));
      setPreview(null);
    } catch (error) {
      setBackupNote(backupErrorNote(error));
    } finally {
      setImporting(false);
    }
  }

  async function importReplace(): Promise<void> {
    if (preview === null) return;
    // Explicit confirmation (§9.3): warns about data loss and offers a
    // backup of the current data first; the file itself is unencrypted.
    if (!window.confirm(t("backup.confirmReplace"))) {
      setBackupNote(t("pdf.cancelled"));
      return;
    }
    setImporting(true);
    try {
      await importBackup(preview.backup);
      setBackupNote(t("backup.imported"));
      setPreview(null);
    } catch (error) {
      setBackupNote(backupErrorNote(error));
    } finally {
      setImporting(false);
    }
  }

  return (
    <main className="app">
      <h1>{t("settings.title")}</h1>

      <section>
        <h2>
          {t("settings.profile")} <SaveStatusBadge status={status} />
        </h2>
        <p className="muted">{t("settings.profileHint")}</p>
        <TextField label={t("settings.name")} value={profile.name} onChange={(name) => setProfile({ ...profile, name })} />
        <TextField label={t("settings.phone")} value={profile.phone} onChange={(phone) => setProfile({ ...profile, phone })} />
        <TextField label={t("settings.email")} value={profile.email} onChange={(email) => setProfile({ ...profile, email })} />
        <Button onClick={() => void save()}>{t("common.save")}</Button>
      </section>

      <section>
        <h2>
          {t("settings.regionAndLanguage")} <SaveStatusBadge status={settingsStatus} />
        </h2>
        <p className="muted">{t("settings.regionHint")}</p>
        <label className="field">
          <span className="field-label">{t("settings.region")}</span>
          <select
            value={appSettings.region}
            onChange={(e) => setAppSettings({ ...appSettings, region: e.target.value as AppSettingsData["region"] })}
          >
            {REGION_IDS.map((id) => (
              <option key={id} value={id}>
                {t(`region.${id}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">{t("settings.language")}</span>
          <select
            value={appSettings.uiLanguage}
            onChange={(e) => {
              const uiLanguage = e.target.value as AppSettingsData["uiLanguage"];
              setAppSettings({ ...appSettings, uiLanguage });
              // Applies immediately, without a reload; the choice is persisted
              // with the app settings below and restored at boot.
              setUiLocale(uiLanguage);
            }}
          >
            {UI_LANGUAGES.map((lang) => (
              <option key={lang.locale} value={lang.locale}>
                {lang.selfName}
              </option>
            ))}
          </select>
        </label>
        <p className="muted">{t("settings.languageHint")}</p>
        <Button onClick={() => void saveApp()}>{t("common.save")}</Button>
      </section>

      <section>
        <h2>{t("settings.region")}</h2>
        <p className="muted">{t("settings.version", { version: appVersion })}</p>
        <p>
          {appSettings.region} · {t("currency.label")}: {REGION_REGISTRY[appSettings.region].currency} · {REGION_REGISTRY[appSettings.region].defaultUnitSystem === "metric" ? t("settings.metric") : t("settings.imperial")}
        </p>
        <p className="muted">{online ? t("settings.online") : t("settings.offline")}</p>
        <p className="warning">{t("settings.offlineNote")}</p>
      </section>

      <section>
        <h2>{t("settings.offlineReady")}</h2>
        <p>{readiness === null ? t("settings.offlinePreparing") : t(READINESS_KEYS[readiness])}</p>
        {updateReady && (
          <div className="row-actions">
            <span>{t("update.available")}</span>
            <Button kind="secondary" onClick={applyUpdate}>
              {t("update.reload")}
            </Button>
          </div>
        )}
      </section>

      <section>
        <h2>{t("backup.title")}</h2>
        <p className="muted">{t("backup.hint")}</p>
        <div className="row-actions">
          <Button onClick={exportBackupFile}>{t("backup.export")}</Button>
          <Button kind="secondary" disabled={importing} onClick={() => importInput.current?.click()}>
            {importing ? t("backup.importing") : t("backup.import")}
          </Button>
          <input
            ref={importInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void openBackupPreview(file);
            }}
          />
        </div>
        {backupNote !== null && (
          <p className="muted" role="status">
            {backupNote}
          </p>
        )}
        {preview !== null && (
          <div className="backup-preview">
            <p>
              {t("backup.previewSummary", {
                projects: preview.info.projectCount,
                rooms: preview.info.roomCount,
                works: preview.info.workCount,
              })}
            </p>
            <p className={preview.info.integrityValid ? "muted" : "warning"}>
              {preview.info.integrityValid ? t("backup.integrityOk") : t("backup.integrityBad")}
            </p>
            {!preview.info.integrityValid && (
              <ul>
                {preview.info.issues.map((issue) => (
                  <li key={issue.kind}>{t(ISSUE_KEYS[issue.kind], { count: issue.count })}</li>
                ))}
              </ul>
            )}
            <p className="muted">{t("backup.previewAddNote")}</p>
            <p className="warning">{t("backup.unencrypted")}</p>
            <div className="row-actions">
              <Button disabled={importing || !preview.info.integrityValid} onClick={() => void importCopies()}>
                {t("backup.importAdd")}
              </Button>
              <Button kind="danger" disabled={importing} onClick={() => void importReplace()}>
                {t("backup.importReplace")}
              </Button>
              <Button kind="secondary" disabled={importing} onClick={() => setPreview(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}
      </section>

      <BottomNav current="settings" />
    </main>
  );
}
