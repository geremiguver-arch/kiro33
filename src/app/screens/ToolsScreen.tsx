/**
 * Tools (v7 stage C): the bottom-nav hub for the working toolkit — price
 * list and trash as top-level cards; purchases, templates and CSV export
 * stay inside an estimate (per-project), so their card explains where they
 * live instead of dead-linking. Every pre-existing screen stays reachable.
 */

import { t } from "../../i18n";
import { BottomNav, CardLink } from "../components";
import { IconBackup, IconInfo, IconInstall, IconPrices, IconTrash } from "../icons";

export function ToolsScreen() {
  return (
    <main className="app">
      <h1>{t("nav.tools")}</h1>
      <p className="muted">{t("tools.subtitle")}</p>

      <CardLink to="#/prices" icon={<IconPrices size={28} />} title={t("prices.title")} hint={t("tools.priceListHint")} />
      <CardLink to="#/trash" icon={<IconTrash size={28} />} title={t("trash.title")} hint={t("tools.trashHint")} />
      <CardLink to="#/install" icon={<IconInstall size={28} />} title={t("install.title")} hint={t("tools.installHint")} />
      <CardLink to="#/about" icon={<IconInfo size={28} />} title={t("about.title")} hint={t("tools.aboutHint")} />

      <article className="card card-accent-gold tools-project-hint">
        <div className="tools-hint-icon" aria-hidden="true">
          <IconBackup size={28} />
        </div>
        <div>
          <strong>{t("tools.projectTools")}</strong>
          <p className="muted">{t("tools.projectHint")}</p>
        </div>
      </article>

      <BottomNav current="tools" />
    </main>
  );
}
