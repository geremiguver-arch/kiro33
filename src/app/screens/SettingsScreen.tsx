/**
 * Settings (F-09 scope for the MVP): the contractor profile used on the
 * estimate document, the fixed US region, backup export/import (§9.3) and
 * the offline-readiness status (§9.1).
 */

import { useEffect, useRef, useState } from "react";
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
import { BackupError, backupBytes, exportBackup, importBackup, parseBackupJson } from "../../data/backup";
import { downloadJson } from "../share";
import { applyUpdate, offlineReadiness, onUpdateAvailable, type OfflineReadiness } from "../pwa";
import { BottomNav, Button, SaveStatusBadge, TextField, type SaveStatus } from "../components";

const READINESS_KEYS: Record<OfflineReadiness, "settings.offlineReady" | "settings.offlinePreparing" | "settings.offlineUnsupported"> = {
  ready: "settings.offlineReady",
  preparing: "settings.offlinePreparing",
  unsupported: "settings.offlineUnsupported",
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
  const importInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadProfile().then(setProfile);
    void loadAppSettings().then(setAppSettings);
    void offlineReadiness().then(setReadiness);
    const offUpdate = onUpdateAvailable(() => setUpdateReady(true));
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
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

  async function importBackupFile(file: File): Promise<void> {
    setImporting(true);
    try {
      const backup = parseBackupJson(await file.text());
      if (!window.confirm(t("backup.confirmOverwrite"))) {
        setBackupNote(t("pdf.cancelled"));
        return;
      }
      await importBackup(backup);
      setBackupNote(t("backup.imported"));
    } catch (error) {
      setBackupNote(error instanceof BackupError && error.code === "SCHEMA_TOO_NEW" ? t("backup.errorTooNew") : t("backup.errorInvalid"));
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
              if (file) void importBackupFile(file);
            }}
          />
        </div>
        {backupNote !== null && (
          <p className="muted" role="status">
            {backupNote}
          </p>
        )}
      </section>

      <BottomNav current="settings" />
    </main>
  );
}
