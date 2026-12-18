import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { registerServiceWorker } from "./pwa";
import { loadAppSettings, purgeExpiredTrash } from "../data/repo";
import { setUiLocale } from "../i18n";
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
void loadAppSettings().then((settings) => setUiLocale(settings.uiLanguage));

// v3 trash auto-clean at startup. Best-effort: a failed sweep keeps items in
// the trash, which is the safe direction — nothing is lost either way.
void purgeExpiredTrash().catch(() => {});

registerServiceWorker();
