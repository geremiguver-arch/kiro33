/**
 * App shell: routes over the stage-3 screens. Everything below the shell
 * renders core output; no numbers are computed here.
 */

import { ProjectsScreen } from "./screens/ProjectsScreen";
import { ProjectScreen } from "./screens/ProjectScreen";
import { RoomScreen } from "./screens/RoomScreen";
import { ResultScreen } from "./screens/ResultScreen";
import { PriceListScreen } from "./screens/PriceListScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { useRoute } from "./router";
import { t } from "../i18n/en-US";

export function App() {
  const route = useRoute();
  switch (route.name) {
    case "projects":
      return <ProjectsScreen />;
    case "project":
      return <ProjectScreen key={route.projectId} projectId={route.projectId} />;
    case "room":
      return <RoomScreen key={route.roomId} projectId={route.projectId} roomId={route.roomId} />;
    case "result":
      return <ResultScreen key={route.roomId} projectId={route.projectId} roomId={route.roomId} />;
    case "prices":
      return <PriceListScreen />;
    case "settings":
      return <SettingsScreen />;
    case "unknown":
      return (
        <main className="app">
          <h1>{t("notfound.title")}</h1>
          <p>{t("notfound.hint")}</p>
          <a href="#/">{t("nav.back")}</a>
        </main>
      );
  }
}
