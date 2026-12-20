/**
 * Room measurement (F-03) with living input: dimensions, per-kind opening
 * groups (count × width × height), per-wall panorama. The summary renders
 * core geometry output only — rawWall per wall, deductions, wallNet,
 * floor area — never a local recomputation (GEO-03).
 *
 * Works (F-04): plaster/tile editors over the core parameters. Saving
 * (F-12): one transaction writes the room, the works and the recalculation
 * snapshot; the status badge flips only after the write is confirmed.
 */

import { useEffect, useState } from "react";
import { t } from "../../i18n";
import { db, type OpeningGroupData, type RoomRecord, type WorkRecord } from "../../data/db";
import { loadPriceMap, savePriceMinor, saveRoomWithWorks, uuid, worksOfRoom } from "../../data/repo";
import { saveRoomAsTemplate } from "../../data/templates";
import { isDemoMode } from "../../demo";
import { DemoPaywallDialog } from "../components";
import {
  areaDisplay,
  computeRoomSummary,
  computeWorkEstimate,
  DEFAULT_PLASTER_PARAMS,
  DEFAULT_PLASTER_PARAMS_METRIC,
  DEFAULT_TILE_PARAMS,
  DEFAULT_TILE_PARAMS_METRIC,
  DEFAULT_PAINT_PARAMS,
  DEFAULT_PAINT_PARAMS_METRIC,
  readAdjustments,
  readWorkParams,
  type PriceMap,
  type WorkParams,
} from "../model/workflow";
import { serializeSnapshot } from "../model/snapshot";
import { LIMITS } from "../../core/units";
import { WALL_IDS, type WallId } from "../../core/geometry";
import { BackBar, Button, ConfirmDialog, CountField, FlowStrip, NumField, SaveStatusBadge, TextField, Toggle, type SaveStatus } from "../components";
import { IconPaint, IconPlaster, IconTile } from "../icons";
import { PlasterEditor } from "./plaster-editor";
import { TileEditor } from "./tile-editor";
import { PaintEditor } from "./paint-editor";
import { type WorkDraft } from "./work-form-shared";

export function RoomScreen({ projectId, roomId }: { projectId: string; roomId: string }) {
  const [room, setRoom] = useState<RoomRecord | null>(null);
  const [projectUnitSystem, setProjectUnitSystem] = useState<"imperial" | "metric">("imperial");
  const [works, setWorks] = useState<WorkDraft[] | null>(null);
  const [prices, setPrices] = useState<PriceMap | null>(null);
  const [missing, setMissing] = useState(false);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  // Stage 2: the panorama question for a new opening group goes through the
  // shared ConfirmDialog instead of window.confirm.
  const [pendingOpeningKind, setPendingOpeningKind] = useState<"door" | "window" | null>(null);
  // v4 stage 4: save this room's works as a reusable room template.
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateFlash, setTemplateFlash] = useState(false);
  // v7 stage B: templates are a paywall feature — in the demo the save
  // button is a trigger: a click opens the friendly paywall dialog.
  const [templatePaywall, setTemplatePaywall] = useState(false);
  /** The last saved work records of this room — a template stores those. */
  const [savedWorks, setSavedWorks] = useState<WorkRecord[]>([]);

  useEffect(() => {
    void (async () => {
      const [loadedPrices, loadedRoom, loadedProject] = await Promise.all([
        loadPriceMap(),
        db.rooms.get(roomId),
        db.projects.get(projectId),
      ]);
      if (!loadedRoom || loadedRoom.projectUuid !== projectId || !loadedProject) {
        setMissing(true);
        return;
      }
      const unitSystem = loadedProject.unitSystem;
      setProjectUnitSystem(unitSystem);
      const workRecords = await worksOfRoom(projectId, roomId);
      setPrices(loadedPrices);
      setRoom(loadedRoom);
      setSavedWorks(workRecords);
      setWorks(
        workRecords.map((w) => ({
          workUuid: w.uuid,
          calculator: w.calculator,
          params: readWorkParams(w.params, unitSystem),
          adjustments: readAdjustments(w.params),
          manualEdits: [...w.manualEdits],
        })),
      );
    })();
  }, [projectId, roomId]);

  if (missing) {
    return (
      <main className="app">
        <h1>{t("notfound.title")}</h1>
        <p>{t("notfound.hint")}</p>
        <a href={`#/project/${projectId}`}>{t("nav.back")}</a>
      </main>
    );
  }
  if (room === null || works === null || prices === null) {
    return (
      <main className="app" aria-busy="true">
        <div className="skeleton" />
        <div className="skeleton" />
      </main>
    );
  }

  // The one geometry computation for the live summary (GEO-03).
  const geometry = computeRoomSummary(room, projectUnitSystem);
  const metric = projectUnitSystem === "metric";

  function patchRoom(patch: Partial<RoomRecord>): void {
    setRoom((prev) => (prev ? { ...prev, ...patch } : prev));
  }

  /** v7 stage A: a valid inline price writes through to the price list and re-reads the map. */
  function onInlinePrice(catalogId: string, minor: number): void {
    void savePriceMinor(catalogId, minor).then(() => void loadPriceMap().then(setPrices));
  }

  function patchOpeningGroup(groupId: string, patch: Partial<OpeningGroupData>): void {
    setRoom((prev) =>
      prev
        ? {
            ...prev,
            openingGroups: prev.openingGroups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)),
          }
        : prev,
    );
  }

  const addOpeningGroup = (kind: "door" | "window"): void => {
    if (room.panoramicWalls.length > 0) {
      setPendingOpeningKind(kind);
      return;
    }
    createOpeningGroup(kind, false);
  };

  const createOpeningGroup = (kind: "door" | "window", confirmedOutsidePanorama: boolean): void => {
    // Demo opening sizes per region profile (GEO-02): US 36×80/48×36 in,
    // metric regions 0.90×2.10 m / 2.00×1.50 m.
    // GEO-02 (v2): with a panorama present the user is asked right away
    // whether the unassigned opening sits outside it; the answer persists on
    // the group and can be changed later in the group editor.
    // Both dialog answers create the group; confirm marks it outside the
    // panorama, cancel keeps it unconfirmed (the hint stays visible).
    const group: OpeningGroupData = metric
      ? {
          id: uuid(),
          kind,
          count: 1,
          widthIn: null,
          heightIn: null,
          widthM: kind === "door" ? "0.9" : "2.0",
          heightM: kind === "door" ? "2.1" : "1.5",
          wallId: null,
          confirmedOutsidePanorama,
        }
      : {
          id: uuid(),
          kind,
          count: 1,
          widthIn: kind === "door" ? "36" : "48",
          heightIn: kind === "door" ? "80" : "36",
          widthM: null,
          heightM: null,
          wallId: null,
          confirmedOutsidePanorama,
        };
    setRoom((prev) => (prev ? { ...prev, openingGroups: [...prev.openingGroups, group] } : prev));
  };

  function patchWork(workUuid: string, params: WorkParams): void {
    setWorks((prev) =>
      prev ? prev.map((w) => (w.workUuid === workUuid ? { ...w, params } : w)) : prev,
    );
  }

  function addWork(kind: "PL" | "TI" | "PA"): void {
    const work: WorkDraft = {
      workUuid: uuid(),
      calculator: kind,
      params:
        kind === "PL"
          ? metric
            ? { ...DEFAULT_PLASTER_PARAMS_METRIC }
            : { ...DEFAULT_PLASTER_PARAMS }
          : kind === "TI"
            ? metric
              ? structuredClone(DEFAULT_TILE_PARAMS_METRIC)
              : structuredClone(DEFAULT_TILE_PARAMS)
            : metric
              ? structuredClone(DEFAULT_PAINT_PARAMS_METRIC)
              : structuredClone(DEFAULT_PAINT_PARAMS),
      adjustments: readAdjustments({}),
      manualEdits: [],
    };
    setWorks((prev) => (prev ? [...prev, work] : [work]));
  }

  function removeWork(workUuid: string): void {
    setWorks((prev) => (prev ? prev.filter((w) => w.workUuid !== workUuid) : prev));
  }

  async function save(): Promise<void> {
    if (room === null || works === null || prices === null) return;
    setSaveStatus("saving");
    try {
      await saveRoomWithWorks({
        room,
        works: works.map((w) => {
          const estimate = computeWorkEstimate(room, w.params, w.manualEdits, prices, w.adjustments);          return {
            params: paramsToJson(w),
            manualEdits: [...w.manualEdits],
            calculator: w.calculator,
            resultJson: serializeSnapshot(estimate.base, estimate.effective, estimate.summary),
          };
        }),
      });
      setSaveStatus("saved");
    } catch {
      setSaveStatus("error");
    }
  }

  return (
    <main className="app">
      <BackBar title={room.name} backHref={`#/project/${projectId}`} />
      <h1>
        {room.name} <SaveStatusBadge status={saveStatus} />
      </h1>
      <FlowStrip current="room" />

      <section>
        <h2>{t("room.name")}</h2>
        <TextField label={t("room.name")} value={room.name} onChange={(name) => patchRoom({ name })} />
        <h3>{t("room.dimensions")}</h3>
        <div className="field-grid">
          {metric ? (
            <>
              <NumField label={t("room.lengthM")} value={room.lengthM ?? ""} placeholder={t("room.hintLengthM")} onChange={(lengthM) => patchRoom({ lengthM })} />
              <NumField label={t("room.widthM")} value={room.widthM ?? ""} placeholder={t("room.hintWidthM")} onChange={(widthM) => patchRoom({ widthM })} />
              <NumField label={t("room.heightM")} value={room.heightM ?? ""} placeholder={t("room.hintHeightM")} onChange={(heightM) => patchRoom({ heightM })} />
            </>
          ) : (
            <>
              <NumField label={t("room.lengthFt")} value={room.lengthFt} placeholder={t("room.hintLengthFt")} onChange={(lengthFt) => patchRoom({ lengthFt })} />
              <NumField label={t("room.widthFt")} value={room.widthFt} placeholder={t("room.hintWidthFt")} onChange={(widthFt) => patchRoom({ widthFt })} />
              <NumField label={t("room.heightFt")} value={room.heightFt} placeholder={t("room.hintHeightFt")} onChange={(heightFt) => patchRoom({ heightFt })} />
            </>
          )}
        </div>

        <h3>{t("room.panorama")}</h3>
        <div className="toggle-grid">
          {WALL_IDS.map((wallId) => (
            <Toggle
              key={wallId}
              label={wallId}
              checked={room.panoramicWalls.includes(wallId)}
              onChange={(checked) =>
                patchRoom({
                  panoramicWalls: checked
                    ? [...room.panoramicWalls, wallId]
                    : room.panoramicWalls.filter((w) => w !== wallId),
                })
              }
            />
          ))}
        </div>
      </section>

      <section>
        <h2>{t("room.openings")}</h2>
        {(["door", "window"] as const).map((kind) => (
          <div key={kind}>
            <h3>{kind === "door" ? t("room.doors") : t("room.windows")}</h3>
            {room.openingGroups
              .filter((g) => g.kind === kind)
              .map((group) => (
                <div key={group.id} className="card opening-group">
                  <CountField
                    label={t("room.count")}
                    value={group.count}
                    max={LIMITS.DISCRETE_MAX}
                    onValue={(count) => patchOpeningGroup(group.id, { count: count ?? 0 })}
                  />
                  {metric ? (
                    <>
                      <NumField label={t("room.widthM")} value={group.widthM ?? ""} onChange={(v) => patchOpeningGroup(group.id, { widthM: v === "" ? null : v })} />
                      <NumField label={t("room.heightM")} value={group.heightM ?? ""} onChange={(v) => patchOpeningGroup(group.id, { heightM: v === "" ? null : v })} />
                    </>
                  ) : (
                    <>
                      <NumField label={t("room.widthIn")} value={group.widthIn ?? ""} onChange={(v) => patchOpeningGroup(group.id, { widthIn: v === "" ? null : v })} />
                      <NumField label={t("room.heightIn")} value={group.heightIn ?? ""} onChange={(v) => patchOpeningGroup(group.id, { heightIn: v === "" ? null : v })} />
                    </>
                  )}
                  <label className="field">
                    <span className="field-label">{t("room.wall")}</span>
                    <select
                      value={group.wallId ?? ""}
                      onChange={(e) => patchOpeningGroup(group.id, { wallId: e.target.value === "" ? null : (e.target.value as WallId) })}
                    >
                      <option value="">{t("room.wallAny")}</option>
                      {WALL_IDS.map((w) => (
                        <option key={w} value={w}>
                          {w}
                        </option>
                      ))}
                    </select>
                  </label>
                  {group.wallId === null && room.panoramicWalls.length > 0 && (
                    <div>
                      {group.confirmedOutsidePanorama !== true && (
                        <p className="warning">{t("room.openingOutsidePanoramaHint")}</p>
                      )}
                      <Toggle
                        label={t("room.openingOutsidePanorama")}
                        checked={group.confirmedOutsidePanorama === true}
                        onChange={(checked) => patchOpeningGroup(group.id, { confirmedOutsidePanorama: checked })}
                      />
                    </div>
                  )}
                  <Button kind="secondary" onClick={() => patchRoom({ openingGroups: room.openingGroups.filter((g) => g.id !== group.id) })}>
                    {t("common.remove")}
                  </Button>
                </div>
              ))}
            <Button kind="secondary" onClick={() => addOpeningGroup(kind)}>
              {kind === "door" ? t("room.addDoorGroup") : t("room.addWindowGroup")}
            </Button>
          </div>
        ))}
      </section>

      <section>
        <h2>{t("room.summary")}</h2>
        <dl className="summary">
          <dt>{t("room.netWall")}</dt>
          <dd>
            {areaDisplay(geometry.wallNetM2, projectUnitSystem)} {metric ? t("unit.m2") : t("unit.sqft")}
          </dd>
          <dt>{t("room.deductions")}</dt>
          <dd>
            {areaDisplay(geometry.openingsDeductedM2, projectUnitSystem)} {metric ? t("unit.m2") : t("unit.sqft")}
          </dd>
          <dt>{t("room.floorArea")}</dt>
          <dd>
            {areaDisplay(geometry.floorM2, projectUnitSystem)} {metric ? t("unit.m2") : t("unit.sqft")}
          </dd>
        </dl>
        {geometry.preliminary && <p className="warning">{t("room.preliminary")}</p>}
        {geometry.warnings.map((w) => (
          <p key={`${w.code}-${w.subject}`} className="warning">
            {w.message}
          </p>
        ))}
        <dl className="summary">
          {geometry.walls.map((wall) => (
            <div key={wall.wallId} className="wall-row">
              <dt>
                {wall.wallId}
                {wall.panoramic ? ` (${t("geo.panorama")})` : ""}
              </dt>
              <dd>
                {t("room.rawWall")}: {areaDisplay(wall.rawWallM2, projectUnitSystem)} {metric ? t("unit.m2") : t("unit.sqft")}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section>
        <h2>{t("work.title")}</h2>
        {works.length === 0 && <p className="muted">{t("work.none")}</p>}
        {works.map((work) => (
          <WorkEditor key={work.workUuid} work={work} prices={prices} onParams={(params) => patchWork(work.workUuid, params)} onPrice={onInlinePrice} onRemove={() => removeWork(work.workUuid)} />
        ))}
        <div className="row-actions">
          <Button kind="secondary" onClick={() => addWork("PL")}>
            <IconPlaster size={18} /> {t("work.addPlaster")}
          </Button>
          <Button kind="secondary" onClick={() => addWork("TI")}>
            <IconTile size={18} /> {t("work.addTile")}
          </Button>
          <Button kind="secondary" onClick={() => addWork("PA")}>
            <IconPaint size={18} /> {t("work.addPaint")}
          </Button>
        </div>
      </section>

      <div className="row-actions save-row">
        <Button onClick={() => void save()}>{t("common.save")}</Button>
        <a className="btn btn-secondary" href={`#/project/${projectId}/room/${roomId}/result`}>
          {t("result.title")}
        </a>
        {room !== null && works !== null && works.length > 0 && (
          <Button
            kind="secondary"
            onClick={() => {
              if (isDemoMode()) {
                setTemplatePaywall(true);
                return;
              }
              setTemplateName(t("templates.nameFromRoom", { room: room.name }));
              setSavingTemplate(true);
            }}
          >
            {t("templates.saveAsTemplate")}
          </Button>
        )}
      </div>

      {savingTemplate && room !== null && works !== null && (
        <section aria-label={t("templates.saveAsTemplate")}>
          <TextField
            label={t("templates.templateName")}
            value={templateName}
            onChange={setTemplateName}
          />
          <div className="row-actions">
            <Button
              disabled={templateName.trim() === ""}
              onClick={() => {
                void saveRoomAsTemplate(room, savedWorks, templateName.trim()).then(() => {
                  setSavingTemplate(false);
                  setTemplateFlash(true);
                  window.setTimeout(() => setTemplateFlash(false), 1500);
                });
              }}
            >
              {t("common.save")}
            </Button>
            <Button kind="secondary" onClick={() => setSavingTemplate(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </section>
      )}
      {templateFlash && <p className="muted">{t("templates.saved")}</p>}
      {templatePaywall && <DemoPaywallDialog onClose={() => setTemplatePaywall(false)} />}

      {pendingOpeningKind !== null && (
        <ConfirmDialog
          message={t("room.openingConfirmDialog")}
          onConfirm={() => {
            createOpeningGroup(pendingOpeningKind, true);
            setPendingOpeningKind(null);
          }}
          onCancel={() => {
            createOpeningGroup(pendingOpeningKind, false);
            setPendingOpeningKind(null);
          }}
        />
      )}
    </main>
  );
}

/** Parameters as stored JSON; workUuid and adjustments ride along (repo contract). */
function paramsToJson(work: WorkDraft): Record<string, unknown> {
  return { ...work.params, adjustments: work.adjustments, workUuid: work.workUuid };
}

/** Collapsible parameter editor per work kind. */
function WorkEditor({
  work,
  prices,
  onParams,
  onPrice,
  onRemove,
}: {
  work: WorkDraft;
  prices: PriceMap;
  onParams: (params: WorkParams) => void;
  /** Writes a valid inline price through to the price list (v7 stage A). */
  onPrice: (catalogId: string, minor: number) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(work.params.kind === "PL");
  const title =
    work.params.kind === "PL"
      ? t("work.plaster")
      : work.params.kind === "TI"
        ? t("work.tile")
        : t("work.paint");
  return (
    <article className="card">
      <button type="button" className="card-header" onClick={() => setOpen(!open)} aria-expanded={open}>
        <strong>{title}</strong>
      </button>
      {open && (
        <div>
          <p className="muted">{t("price.inlineHint")}</p>
          {work.params.kind === "PL" ? (
            <PlasterEditor params={work.params} prices={prices} onPrice={onPrice} onParams={onParams} />
          ) : work.params.kind === "TI" ? (
            <TileEditor params={work.params} prices={prices} onPrice={onPrice} onParams={onParams} />
          ) : (
            <PaintEditor params={work.params} prices={prices} onPrice={onPrice} onParams={onParams} />
          )}
          <div className="row-actions">
            <Button kind="danger" onClick={onRemove}>
              {t("common.remove")}
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}

