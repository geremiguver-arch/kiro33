/**
 * App shell: routes over the stage-3 screens. Everything below the shell
 * renders core output; no numbers are computed here.
 */

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HomeScreen } from "./screens/HomeScreen";
import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ProjectScreen } from "./screens/ProjectScreen";
import { RoomScreen } from "./screens/RoomScreen";
import { ResultScreen } from "./screens/ResultScreen";
import { PdfScreen } from "./screens/PdfScreen";
import { ProcurementScreen } from "./screens/ProcurementScreen";
import { PriceListScreen } from "./screens/PriceListScreen";
import { ToolsScreen } from "./screens/ToolsScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { TrashScreen } from "./screens/TrashScreen";
import { InstallScreen } from "./screens/InstallScreen";
import { AboutScreen } from "./screens/AboutScreen";
import { useRoute } from "./router";
import { t, getUiLocale, subscribeUiLocale } from "../i18n";
import { isDemoMode } from "../demo";
import { welcomePending, markWelcomeSeen } from "./quick-estimate";
import { applyUpdate, onUpdateAvailable } from "./pwa";
import { DemoBanner, WelcomeOverlay } from "./components";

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
  // v7 stage A: the first-run welcome shows until Start; the flag lives in
  // localStorage (the Dexie schema is untouched). The app mounts beneath the
  // overlay, so no state is lost.
  const [welcome, setWelcome] = useState(welcomePending);
  // v7 stage A: cheap-device politeness — running animations pause when the
  // tab is hidden (visibilitychange), resumed on return.
  useEffect(() => {
    const apply = (): void => {
      document.body.classList.toggle("animations-paused", document.hidden);
    };
    apply();
    document.addEventListener("visibilitychange", apply);
    return () => document.removeEventListener("visibilitychange", apply);
  }, []);
  // Predictable focus after navigation: the screen container takes focus on
  // every route change (the dialog triggers already get focus back via
  // ConfirmDialog's cleanup).
  const screenRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    screenRef.current?.focus({ preventScroll: true });
  }, [route]);
  const screen = (() => {
    switch (route.name) {
    case "home":
      return <HomeScreen />;
    case "estimates":
      return <ProjectsScreen />;
    case "tools":
      return <ToolsScreen />;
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
  // Stage C: the route key re-mounts the view so the slide-in transition
  // (CSS, transform/opacity only) runs on every navigation.
  const routeKey = route.name === "home" || route.name === "estimates" || route.name === "tools" || route.name === "settings" || route.name === "prices" || route.name === "trash" || route.name === "install" || route.name === "about" || route.name === "unknown"
    ? route.name
    : `${route.name}:${route.projectId}`;
  return (
    <div ref={screenRef} tabIndex={-1} style={{ outline: "none" }}>
      {isDemoMode() && <DemoBanner />}
      <UpdateNotice />
      <div key={routeKey} className="screen-view">
        {screen}
      </div>
      {welcome && (
        <WelcomeOverlay
          onStart={() => {
            markWelcomeSeen();
            setWelcome(false);
          }}
        />
      )}
    </div>
  );
}
