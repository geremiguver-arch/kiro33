/**
 * App shell: routes over the stage-3 screens. Everything below the shell
 * renders core output; no numbers are computed here.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ProjectScreen } from "./screens/ProjectScreen";
import { RoomScreen } from "./screens/RoomScreen";
import { ResultScreen } from "./screens/ResultScreen";
import { PdfScreen } from "./screens/PdfScreen";
import { ProcurementScreen } from "./screens/ProcurementScreen";
import { PriceListScreen } from "./screens/PriceListScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { TrashScreen } from "./screens/TrashScreen";
import { InstallScreen } from "./screens/InstallScreen";
import { AboutScreen } from "./screens/AboutScreen";
import { useRoute } from "./router";
import { t, getUiLocale, subscribeUiLocale } from "../i18n";
import { isDemoMode } from "../demo";
import { applyUpdate, onUpdateAvailable } from "./pwa";
import { DemoBanner } from "./components";

/** §9.1: a ready service-worker update surfaces as a notice, never auto-applies. */
function UpdateNotice() {
  const [available, setAvailable] = useState(false);
  useEffect(() => onUpdateAvailable(() => setAvailable(true)), []);
  if (!available) return null;
  return (
    <div className="update-notice" role="status">
      <span>{t("update.available")}</span>
      <button type="button" className="btn btn-secondary" onClick={applyUpdate}>
        {t("update.reload")}
      </button>
    </div>
  );
}

export function App() {
  // Re-render the whole tree when the UI language changes (runtime switch,
  // no reload; REG-T-US keeps region out of this decision).
  useSyncExternalStore(subscribeUiLocale, getUiLocale);
  const route = useRoute();
  // Predictable focus after navigation: the screen container takes focus on
  // every route change (the dialog triggers already get focus back via
  // ConfirmDialog's cleanup).
  const screenRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    screenRef.current?.focus({ preventScroll: true });
  }, [route]);
  const screen = (() => {
    switch (route.name) {
    case "projects":
      return <ProjectsScreen />;
    case "project":
      return <ProjectScreen key={route.projectId} projectId={route.projectId} />;
    case "room":
      return <RoomScreen key={route.roomId} projectId={route.projectId} roomId={route.roomId} />;
    case "result":
      return <ResultScreen key={route.roomId} projectId={route.projectId} roomId={route.roomId} />;
    case "pdf":
      return <PdfScreen key={route.projectId} projectId={route.projectId} />;
    case "purchases":
      return <ProcurementScreen key={route.projectId} projectId={route.projectId} />;
    case "prices":
      return <PriceListScreen />;
    case "settings":
      return <SettingsScreen />;
    case "trash":
      return <TrashScreen />;
    case "install":
      return <InstallScreen />;
    case "about":
      return <AboutScreen />;
    case "unknown":
      return (
        <main className="app">
          <h1>{t("notfound.title")}</h1>
          <p>{t("notfound.hint")}</p>
          <a href="#/">{t("nav.back")}</a>
        </main>
      );
    }
  })();
  return (
    <div ref={screenRef} tabIndex={-1} style={{ outline: "none" }}>
      {isDemoMode() && <DemoBanner />}
      <UpdateNotice />
      {screen}
    </div>
  );
}
