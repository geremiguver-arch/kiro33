/**
 * Home (v7 stage C): the friendly landing — a time-of-day greeting, the
 * gold Quick estimate hero, the three most recent projects, a link to the
 * full Estimates list, all over the living background scene. The greeting
 * is hour-based; the data loads after the first paint like the list screen.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { db, type ProjectRecord } from "../../data/db";
import { loadPriceMap } from "../../data/repo";
import { estimateFromRecords } from "../model/workflow";
import { formatProjectMoney } from "../model/format";
import { HomeBackground } from "../HomeBackground";
import { BottomNav, QuickEstimateButton } from "../components";

/** §4: the greeting follows the device clock. */
export function greetingKey(now: Date): "home.greetingMorning" | "home.greetingAfternoon" | "home.greetingEvening" | "home.greetingNight" {
  const hour = now.getHours();
  if (hour < 12) return "home.greetingMorning";
  if (hour < 17) return "home.greetingAfternoon";
  if (hour < 22) return "home.greetingEvening";
  return "home.greetingNight";
}

interface RecentRow {
  project: ProjectRecord;
  totalMinor: bigint | null;
}

export function HomeScreen() {
  const [greeting] = useState(() => greetingKey(new Date()));
  const [recent, setRecent] = useState<RecentRow[] | null>(null);

  useEffect(() => {
    void (async () => {
      const prices = await loadPriceMap();
      const projects = (await db.projects.toArray())
        .filter((project) => project.deletedAt === undefined)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 3);
      const rows = await Promise.all(
        projects.map(async (project) => {
          const works = (await db.works.where("projectUuid").equals(project.uuid).toArray()).filter(
            (work) => work.deletedAt === undefined,
          );
          let total: bigint | null = 0n;
          for (const work of works) {
            const room = await db.rooms.where("uuid").equals(work.roomUuids[0] ?? "").first();
            if (!room || room.deletedAt !== undefined) continue;
            const estimate = estimateFromRecords(room, work.params, work.manualEdits, prices);
            total = (total ?? 0n) + (estimate.summary.docNetMinor ?? estimate.summary.knownPartMinor);
          }
          return { project, totalMinor: total };
        }),
      );
      setRecent(rows);
    })();
  }, []);

  return (
    <div className="home-screen">
      <HomeBackground />
      <main className="app home-content">
        <h1 className="home-greeting">{t(greeting)}</h1>
        <p className="home-subtitle">{t("home.quickEstimateHint")}</p>

        <QuickEstimateButton />

        <h2>{t("home.recentTitle")}</h2>
        {recent === null ? (
          <div className="skeleton" />
        ) : recent.length === 0 ? (
          <p className="muted">{t("projects.empty")}</p>
        ) : (
          recent.map(({ project, totalMinor }) => (
            <article key={project.uuid} className="card card-accent-gold">
              <a className="card-link" href={`#/project/${project.uuid}`}>
                <strong>{project.name}</strong>
                <span className="total">
                  {t("projects.total")}: {formatProjectMoney(totalMinor, project.currency, project.formatLocale)}
                </span>
              </a>
            </article>
          ))
        )}
        <a className="link-gold home-all-link" href="#/estimates">
          {t("home.allEstimates")}
        </a>

        <BottomNav current="home" />
      </main>
    </div>
  );
}
