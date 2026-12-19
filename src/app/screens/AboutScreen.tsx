/**
 * "About the app" (v5 stage 2): a static page — purpose, the plain-text
 * privacy policy, the backup note and the engineering disclaimer — with the
 * app version from package.json (the same source the Settings screen uses).
 * No external requests, no data reads: safe to render anywhere.
 */

import { version as appVersion } from "../../../package.json";
import { t } from "../../i18n";
import { BackBar, BottomNav } from "../components";

export function AboutScreen() {
  return (
    <main className="app">
      <BackBar title={t("about.title")} backHref="#/settings" />
      <h1>{t("about.title")}</h1>

      <section>
        <h2>{t("app.title")}</h2>
        <p>{t("about.purpose")}</p>
        <p className="muted">{t("settings.version", { version: appVersion })}</p>
      </section>

      <section>
        <h2>{t("about.privacyTitle")}</h2>
        <p>{t("about.privacy")}</p>
        <p>{t("about.backups")}</p>
      </section>

      <section>
        <p className="warning">{t("about.disclaimer")}</p>
      </section>

      <BottomNav current="settings" />
    </main>
  );
}
