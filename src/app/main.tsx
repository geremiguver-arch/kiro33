import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { registerServiceWorker } from "./pwa";
import { listenForInstallPrompt } from "./install";
import { loadAppSettings, markSeen, purgeExpiredTrash, saveAppSettings } from "../data/repo";
import { setUiLocale } from "../i18n";
import { welcomePending } from "./quick-estimate";
import "../styles.css";

const container = document.getElementById("root");
if (!container) throw new Error("root element is missing");

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Restore the stored UI language once settings load; the first paint stays
// en-US until then (IndexedDB is async). Independent from the region (REG-T-US).
// v7 stage A: on the very first run (no stored settings) the phone's
// navigator.language picks the UI language (en/es/ru/pl) and the region
// defaults come from the existing region registry — the user is never asked.
void loadAppSettings().then((settings) => {
  if (welcomePending()) {
    const lang = navigator.language.toLowerCase();
    const locale = lang.startsWith("ru")
      ? "ru-RU"
      : lang.startsWith("es")
        ? "es-US"
        : lang.startsWith("pl")
          ? "pl-PL"
          : "en-US";
    setUiLocale(locale);
    void saveAppSettings({ region: settings.region, uiLanguage: locale }).catch(() => {});
    return;
  }
  setUiLocale(settings.uiLanguage);
});

// v3 trash auto-clean at startup. Best-effort: a failed sweep keeps items in
// the trash, which is the safe direction — nothing is lost either way.
// markSeen first (v4): the clock watermark must exist before the sweep so a
// backward clock jump is always detected.
void markSeen()
  .then(() => purgeExpiredTrash())
  .catch(() => {});

registerServiceWorker();

// v5 stage 2: capture beforeinstallprompt once at boot so the Settings and
// Install screens can offer the direct install button.
listenForInstallPrompt();
