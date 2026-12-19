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
  backupToJson,
  daysSinceExport,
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
import { loadLastBackupExportAt, markBackupExported, TRASH_RETENTION_DAYS } from "../../data/repo";
import { readStorageStatus, type StorageEstimateStatus } from "../../data/persist";
import {
  BackupCryptoError,
  decryptBackupJson,
  encryptBackupJson,
  exportPasswordMeetsMinLength,
  exportPasswordStrength,
  isEncryptedBackupJson,
  MIN_EXPORT_PASSWORD_LENGTH,
  type ExportPasswordStrength,
} from "../../core/backup-crypto";
import { formatBytes } from "../model/format";
import { downloadJson } from "../share";
import { applyUpdate, offlineReadiness, onPrecacheComplete, onUpdateAvailable, type OfflineReadiness } from "../pwa";
import { canPromptInstall, onInstallPromptAvailable, promptInstall } from "../install";
import { BottomNav, Button, ConfirmDialog, DemoPaywallDialog, SaveStatusBadge, TextField, type SaveStatus } from "../components";
import { isDemoMode } from "../../demo";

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

/** Live strength indicator (v4): weak/medium/strong while typing the password. */
const STRENGTH_KEYS: Record<ExportPasswordStrength, "backup.strengthWeak" | "backup.strengthMedium" | "backup.strengthStrong"> = {
  weak: "backup.strengthWeak",
  medium: "backup.strengthMedium",
  strong: "backup.strengthStrong",
};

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
  // v3: storage status, last-export reminder and the optional export password.
  const [storageStatus, setStorageStatus] = useState<StorageEstimateStatus | null>(null);
  const [backupDays, setBackupDays] = useState<number | null | undefined>(undefined);
  const [exportPassword, setExportPassword] = useState("");
  // v4: the confirmation field, minimum length and the strength indicator
  // close the follow-up review gaps on the export dialog.
  const [exportPasswordConfirm, setExportPasswordConfirm] = useState("");
  const [encryptedJson, setEncryptedJson] = useState<string | null>(null);
  const [importPassword, setImportPassword] = useState("");
  const [decrypting, setDecrypting] = useState(false);
  // Stage 2: import confirmations go through the shared ConfirmDialog.
  const [pendingImport, setPendingImport] = useState<null | "add" | "replace">(null);
  // v5 stage 2: the direct-install button (beforeinstallprompt captured).
  const [promptReady, setPromptReady] = useState(canPromptInstall());
  // v7 stage B: backup export/import is a paywall feature — in the demo the
  // controls stay visible but a click opens the friendly paywall dialog.
  const [paywall, setPaywall] = useState(false);

  useEffect(() => onInstallPromptAvailable(() => setPromptReady(true)), []);

  useEffect(() => {
    void loadProfile().then(setProfile);
    void loadAppSettings().then(setAppSettings);
    void offlineReadiness().then(setReadiness);
    void readStorageStatus().then(setStorageStatus);
    void loadLastBackupExportAt().then((lastExport) => setBackupDays(daysSinceExport(lastExport, new Date())));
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
      setBackupNote(null);
      // v4 export-password gate: a too-short password or a mismatched
      // confirmation blocks the export with a localized error before any
      // crypto runs. Empty password stays the plain-JSON path.
      if (exportPassword !== "" && !exportPasswordMeetsMinLength(exportPassword)) {
        setBackupNote(t("backup.exportPasswordTooShort", { min: MIN_EXPORT_PASSWORD_LENGTH }));
        return;
      }
      if (exportPassword !== exportPasswordConfirm) {
        setBackupNote(t("backup.exportPasswordMismatch"));
        return;
      }
      try {
        const backup = await exportBackup();
        const plain = backupToJson(backup);
        // Optional password: with one set, the file ships as an
        // AES-GCM-PBKDF2 envelope (v2); without one it stays plain JSON.
        const bytes = new TextEncoder().encode(
          exportPassword === "" ? plain : await encryptBackupJson(plain, exportPassword),
        );
        downloadJson(bytes, `smetamaster-backup-${backup.exportedAt.slice(0, 10)}.json`);
        // Reminder (v3): the date of the last SUCCESSFUL export lives in Dexie.
        await markBackupExported();
        setBackupDays(0);
        setBackupNote(exportPassword === "" ? t("pdf.downloaded") : t("backup.exportEncrypted"));
      } catch {
        // The backup was built locally; a failure here means the environment
        // refused the crypto or download step, not a user-facing condition.
        setBackupNote(t("backup.errorInvalid"));
      }
    })();
  }

  async function openBackupPreview(rawJson: string, sizeBytes: number): Promise<void> {
    setBackupNote(null);
    setEncryptedJson(null);
    setImportPassword("");
    try {
      if (sizeBytes > MAX_BACKUP_FILE_BYTES) throw new BackupError("FILE_TOO_LARGE", `file is ${sizeBytes} bytes`);
      // v3: an encrypted file is recognized before parsing and held until
      // the user enters the password.
      if (isEncryptedBackupJson(rawJson)) {
        setEncryptedJson(rawJson);
        return;
      }
      const backup = parseBackupJson(rawJson);
      setPreview({ backup, info: previewBackup(backup) });
    } catch (error) {
      setBackupNote(backupErrorNote(error));
    }
  }

  async function decryptImport(): Promise<void> {
    if (encryptedJson === null) return;
    setDecrypting(true);
    try {
      const plain = await decryptBackupJson(encryptedJson, importPassword);
      const backup = parseBackupJson(plain);
      setPreview({ backup, info: previewBackup(backup) });
      setEncryptedJson(null);
      setImportPassword("");
    } catch (error) {
      setBackupNote(
        error instanceof BackupCryptoError
          ? error.code === "WRONG_PASSWORD"
            ? t("backup.errorWrongPassword")
            : t("backup.errorInvalid")
          : backupErrorNote(error),
      );
    } finally {
      setDecrypting(false);
    }
  }

  function requestImportCopies(): void {
    if (preview === null) return;
    // Explicit confirmation (§9.3): the user must see that COPIES are created.
    setPendingImport("add");
  }

  async function importCopies(): Promise<void> {
    if (preview === null) return;
    setPendingImport(null);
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

  function requestImportReplace(): void {
    if (preview === null) return;
    // Explicit confirmation (§9.3): warns about data loss and offers a
    // backup of the current data first; the file itself is unencrypted.
    setPendingImport("replace");
  }

  async function importReplace(): Promise<void> {
    if (preview === null) return;
    setPendingImport(null);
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
        {/* v5 stage 2: the direct install button — only when the browser
            delivered beforeinstallprompt; otherwise the instructions cover it. */}
        {promptReady && (
          <div className="row-actions">
            <Button onClick={() => void promptInstall()}>{t("install.button")}</Button>
          </div>
        )}
        <p>
          <a href="#/install">{t("settings.install")}</a> · {t("settings.installHint")}
        </p>
        <p>
          <a href="#/about">{t("settings.about")}</a> · {t("settings.aboutHint")}
        </p>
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
        <h2>{t("storage.title")}</h2>
        <p>
          {t("storage.persist")}:{" "}
          {storageStatus === null
            ? t("storage.checking")
            : storageStatus.persisted === null
              ? t("storage.unsupported")
              : storageStatus.persisted
                ? t("storage.persistGranted")
                : t("storage.persistDenied")}
        </p>
        {storageStatus !== null && storageStatus.usageBytes !== null && (
          <p className="muted">
            {storageStatus.quotaBytes !== null
              ? t("storage.usage", { used: formatBytes(storageStatus.usageBytes), quota: formatBytes(storageStatus.quotaBytes) })
              : t("storage.usageOnly", { used: formatBytes(storageStatus.usageBytes) })}
          </p>
        )}
        <p>
          <a href="#/trash">{t("trash.open")}</a> · {t("trash.hint", { days: TRASH_RETENTION_DAYS })}
        </p>
      </section>

      <section>
        <h2>{t("backup.title")}</h2>
        <p className="muted">{t("backup.hint")}</p>
        {isDemoMode() && paywall && <DemoPaywallDialog onClose={() => setPaywall(false)} />}
        <>
        {backupDays !== undefined && (
          <p className="muted" role="status">
            {backupDays === null ? t("backup.lastExportNever") : t("backup.lastExportDays", { count: backupDays })}
          </p>
        )}
        <label className="field">
          <span className="field-label">{t("backup.exportPassword")}</span>
          <input
            type="password"
            value={exportPassword}
            placeholder={t("backup.exportPasswordHint")}
            onChange={(e) => setExportPassword(e.target.value)}
            autoComplete="new-password"
          />
        </label>
        {exportPassword !== "" && (
          <p className="muted" role="status">
            {t(STRENGTH_KEYS[exportPasswordStrength(exportPassword)])}
          </p>
        )}
        {exportPassword !== "" && !exportPasswordMeetsMinLength(exportPassword) && (
          <p className="field-error">{t("backup.exportPasswordTooShort", { min: MIN_EXPORT_PASSWORD_LENGTH })}</p>
        )}
        {exportPassword !== "" && (
          <label className="field">
            <span className="field-label">{t("backup.exportPasswordRepeat")}</span>
            <input
              type="password"
              value={exportPasswordConfirm}
              onChange={(e) => setExportPasswordConfirm(e.target.value)}
              autoComplete="new-password"
            />
            {exportPasswordConfirm !== "" && exportPassword !== exportPasswordConfirm && (
              <span className="field-error">{t("backup.exportPasswordMismatch")}</span>
            )}
          </label>
        )}
        <p className="warning">{t("backup.passwordWarning")}</p>
        <div className="row-actions">
          <Button
            disabled={exportPassword !== "" && (!exportPasswordMeetsMinLength(exportPassword) || exportPassword !== exportPasswordConfirm)}
            onClick={() => (isDemoMode() ? setPaywall(true) : exportBackupFile())}
          >
            {t("backup.export")}
          </Button>
          <Button kind="secondary" disabled={importing} onClick={() => (isDemoMode() ? setPaywall(true) : importInput.current?.click())}>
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
              if (file) void file.text().then((text) => openBackupPreview(text, file.size));
            }}
          />
        </div>
        {encryptedJson !== null && (
          <div className="backup-preview">
            <p>{t("backup.importEncrypted")}</p>
            <label className="field">
              <input
                type="password"
                value={importPassword}
                onChange={(e) => setImportPassword(e.target.value)}
                autoComplete="off"
              />
            </label>
            <div className="row-actions">
              <Button disabled={decrypting || importPassword === ""} onClick={() => void decryptImport()}>
                {decrypting ? t("backup.importing") : t("backup.decrypt")}
              </Button>
              <Button kind="secondary" disabled={decrypting} onClick={() => setEncryptedJson(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}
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
              <Button disabled={importing || !preview.info.integrityValid} onClick={requestImportCopies}>
                {t("backup.importAdd")}
              </Button>
              <Button kind="danger" disabled={importing} onClick={requestImportReplace}>
                {t("backup.importReplace")}
              </Button>
              <Button kind="secondary" disabled={importing} onClick={() => setPreview(null)}>
                {t("common.cancel")}
              </Button>
            </div>
          </div>
        )}
        </>
      </section>

      {pendingImport !== null && preview !== null && (
        <ConfirmDialog
          danger={pendingImport === "replace"}
          message={
            pendingImport === "add"
              ? t("backup.confirmAdd", { projects: preview.info.projectCount })
              : t("backup.confirmReplace")
          }
          onConfirm={() => void (pendingImport === "add" ? importCopies() : importReplace())}
          onCancel={() => {
            setPendingImport(null);
            setBackupNote(t("pdf.cancelled"));
          }}
        />
      )}

      <BottomNav current="settings" />
    </main>
  );
}
