/**
 * Settings (F-07 scope for the MVP): the contractor profile used on the
 * estimate document and the fixed US region. The online/offline indicator
 * reflects the browser state; the app itself is offline-first.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n/en-US";
import { loadProfile, saveProfile, type ContractorProfileData } from "../../data/repo";
import { BottomNav, Button, SaveStatusBadge, TextField, type SaveStatus } from "../components";

export function SettingsScreen() {
  const [profile, setProfile] = useState<ContractorProfileData | null>(null);
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    void loadProfile().then(setProfile);
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  if (profile === null) {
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
        <h2>{t("settings.region")}</h2>
        <p>{t("settings.regionValue")}</p>
        <p className="muted">{online ? t("settings.online") : t("settings.offline")}</p>
        <p className="warning">{t("settings.offlineNote")}</p>
      </section>

      <BottomNav current="settings" />
    </main>
  );
}
