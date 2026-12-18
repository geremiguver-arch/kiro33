import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { registerServiceWorker } from "./pwa";
import { loadAppSettings } from "../data/repo";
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

registerServiceWorker();
