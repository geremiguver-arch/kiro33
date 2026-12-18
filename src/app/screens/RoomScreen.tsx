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
import { db, type ManualEditData, type OpeningGroupData, type RoomRecord } from "../../data/db";
import { loadPriceMap, saveRoomWithWorks, uuid, worksOfRoom } from "../../data/repo";
import {
  areaDisplay,
  computeRoomSummary,
  computeWorkEstimate,
  DEFAULT_PLASTER_PARAMS,
  DEFAULT_PLASTER_PARAMS_METRIC,
  DEFAULT_TILE_PARAMS,
  DEFAULT_TILE_PARAMS_METRIC,
  parseMoneyMinor,
  readAdjustments,
  readWorkParams,
  type AdjustmentsParams,
  type PriceMap,
  type WorkParams,
} from "../model/workflow";
import { serializeSnapshot } from "../model/snapshot";
import { formatMinorPlain } from "../model/format";
import { LIMITS } from "../../core/units";
import { WALL_IDS, type WallId } from "../../core/geometry";
import { BackBar, Button, ConfirmDialog, CountField, MoneyField, NumField, SaveStatusBadge, TextField, Toggle, type SaveStatus } from "../components";

/** Mirrors the layer clamp in readWorkParams (workflow). */
const LAYERS_MAX = 30;

interface WorkDraft {
  workUuid: string;
  calculator: "PL" | "TI";
  params: WorkParams;
  adjustments: AdjustmentsParams;
  manualEdits: ManualEditData[];
}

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

  function addWork(kind: "PL" | "TI"): void {
    const work: WorkDraft = {
      workUuid: uuid(),
      calculator: kind,
      params:
        kind === "PL"
          ? metric
            ? { ...DEFAULT_PLASTER_PARAMS_METRIC }
            : { ...DEFAULT_PLASTER_PARAMS }
          : metric
            ? structuredClone(DEFAULT_TILE_PARAMS_METRIC)
            : structuredClone(DEFAULT_TILE_PARAMS),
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

      <section>
        <h2>{t("room.name")}</h2>
        <TextField label={t("room.name")} value={room.name} onChange={(name) => patchRoom({ name })} />
        <h3>{t("room.dimensions")}</h3>
        <div className="field-grid">
          {metric ? (
            <>
              <NumField label={t("room.lengthM")} value={room.lengthM ?? ""} onChange={(lengthM) => patchRoom({ lengthM })} />
              <NumField label={t("room.widthM")} value={room.widthM ?? ""} onChange={(widthM) => patchRoom({ widthM })} />
              <NumField label={t("room.heightM")} value={room.heightM ?? ""} onChange={(heightM) => patchRoom({ heightM })} />
            </>
          ) : (
            <>
              <NumField label={t("room.lengthFt")} value={room.lengthFt} onChange={(lengthFt) => patchRoom({ lengthFt })} />
              <NumField label={t("room.widthFt")} value={room.widthFt} onChange={(widthFt) => patchRoom({ widthFt })} />
              <NumField label={t("room.heightFt")} value={room.heightFt} onChange={(heightFt) => patchRoom({ heightFt })} />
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
          <WorkEditor key={work.workUuid} work={work} onParams={(params) => patchWork(work.workUuid, params)} onRemove={() => removeWork(work.workUuid)} />
        ))}
        <div className="row-actions">
          <Button kind="secondary" onClick={() => addWork("PL")}>
            {t("work.addPlaster")}
          </Button>
          <Button kind="secondary" onClick={() => addWork("TI")}>
            {t("work.addTile")}
          </Button>
        </div>
      </section>

      <div className="row-actions save-row">
        <Button onClick={() => void save()}>{t("common.save")}</Button>
        <a className="btn btn-secondary" href={`#/project/${projectId}/room/${roomId}/result`}>
          {t("result.title")}
        </a>
      </div>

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
  onParams,
  onRemove,
}: {
  work: WorkDraft;
  onParams: (params: WorkParams) => void;
  onRemove: () => void;
}) {
  const [open, setOpen] = useState(work.params.kind === "PL");
  const title = work.params.kind === "PL" ? t("work.plaster") : t("work.tile");
  return (
    <article className="card">
      <button type="button" className="card-header" onClick={() => setOpen(!open)} aria-expanded={open}>
        <strong>{title}</strong>
      </button>
      {open && (
        <div>
          {work.params.kind === "PL" ? <PlasterEditor params={work.params} onParams={onParams} /> : <TileEditor params={work.params} onParams={onParams} />}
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

function PlasterEditor({ params, onParams }: { params: WorkParams & { kind: "PL" }; onParams: (p: WorkParams) => void }) {
  return params.unitSystem === "metric" ? (
    <MetricPlasterEditor params={params} onParams={onParams} />
  ) : (
    <ImperialPlasterEditor params={params} onParams={onParams} />
  );
}

function ImperialPlasterEditor({
  params,
  onParams,
}: {
  params: WorkParams & { kind: "PL"; unitSystem: "imperial" };
  onParams: (p: WorkParams) => void;
}) {
  return (
    <div>
      <h3>{t("work.main")}</h3>
      <div className="field-grid">
        <NumField label={t("work.thicknessIn")} value={params.thicknessIn} onChange={(v) => onParams({ ...params, thicknessIn: v })} />
        <CountField label={t("work.layers")} value={params.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, layers: layers ?? 1 })} />
        <NumField label={t("work.rateLbFt2In")} value={params.rateLbPerFt2PerIn} onChange={(v) => onParams({ ...params, rateLbPerFt2PerIn: v })} />
        <NumField label={t("work.bagLb")} value={params.bagLb} onChange={(v) => onParams({ ...params, bagLb: v })} />
        <NumField label={t("work.reservePct")} value={params.reservePct} onChange={(v) => onParams({ ...params, reservePct: v })} maxDecimals={2} />
        <NumField label={t("work.laborRate")} value={params.laborRatePerSqftMinor === null ? "" : minorToDollar(params.laborRatePerSqftMinor)} onChange={(v) => onParams({ ...params, laborRatePerSqftMinor: dollarToMinor(v) })} maxDecimals={2} />
        <NumField label={t("work.laborCoef")} value={params.laborCoef} onChange={(v) => onParams({ ...params, laborCoef: v })} />
      </div>

      <h3>{t("work.primer")}</h3>
      <Toggle label={t("work.primer")} checked={params.primer.enabled} onChange={(enabled) => onParams({ ...params, primer: { ...params.primer, enabled } })} />
      {params.primer.enabled && (
        <div className="field-grid">
          <NumField label={t("work.primerRate")} value={params.primer.rateGalPer100Ft2} onChange={(v) => onParams({ ...params, primer: { ...params.primer, rateGalPer100Ft2: v } })} />
          <CountField label={t("work.primerLayers")} value={params.primer.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, primer: { ...params.primer, layers: layers ?? 1 } })} />
          <NumField label={t("work.primerPackL")} value={params.primer.packL} onChange={(v) => onParams({ ...params, primer: { ...params.primer, packL: v } })} />
        </div>
      )}

      <h3>{t("work.beacons")}</h3>
      <Toggle label={t("work.beacons")} checked={params.beacons.enabled} onChange={(enabled) => onParams({ ...params, beacons: { ...params.beacons, enabled } })} />
      {params.beacons.enabled && (
        <div className="field-grid">
          <NumField label={t("work.beaconStepIn")} value={params.beacons.stepIn} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, stepIn: v } })} />
          <NumField label={t("work.beaconLengthFt")} value={params.beacons.lengthFt} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, lengthFt: v } })} />
          <NumField label={t("work.reservePct")} value={params.beacons.reservePct} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, reservePct: v } })} maxDecimals={2} />
          <CountField
            label={t("work.beaconManual")}
            value={params.beacons.manualCount}
            max={LIMITS.DISCRETE_MAX}
            allowEmpty
            onValue={(manualCount) => onParams({ ...params, beacons: { ...params.beacons, manualCount } })}
          />
        </div>
      )}

      <h3>{t("work.mesh")}</h3>
      <Toggle label={t("work.mesh")} checked={params.mesh.enabled} onChange={(enabled) => onParams({ ...params, mesh: { ...params.mesh, enabled } })} />
      {params.mesh.enabled && (
        <div className="field-grid">
          <NumField label={t("work.reservePct")} value={params.mesh.reservePct} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, reservePct: v } })} maxDecimals={2} />
          <NumField label={t("work.meshRollFt2")} value={params.mesh.rollAreaFt2} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, rollAreaFt2: v } })} />
        </div>
      )}

      <h3>{t("work.delivery")}</h3>
      <Toggle label={t("work.delivery")} checked={params.delivery.enabled} onChange={(enabled) => onParams({ ...params, delivery: { ...params.delivery, enabled } })} />
      {params.delivery.enabled && (
        <div className="field-grid">
          <MoneyField
            label={t("work.deliveryAmount")}
            value={params.delivery.amountMinor === null ? "" : minorToDollar(params.delivery.amountMinor)}
            onChange={(v) => onParams({ ...params, delivery: { ...params.delivery, amountMinor: dollarToMinor(v) } })}
          />
        </div>
      )}

      <h3>{t("work.lifting")}</h3>
      <Toggle label={t("work.lifting")} checked={params.lifting.enabled} onChange={(enabled) => onParams({ ...params, lifting: { ...params.lifting, enabled } })} />
      {params.lifting.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.lifting")}</span>
            <select
              value={params.lifting.mode}
              onChange={(e) => onParams({ ...params, lifting: { ...params.lifting, mode: e.target.value === "PER_BAG" ? "PER_BAG" : "FIXED" } })}
            >
              <option value="FIXED">{t("work.liftingFixed")}</option>
              <option value="PER_BAG">{t("work.liftingPerBag")}</option>
            </select>
          </label>
          {params.lifting.mode === "FIXED" ? (
            <MoneyField
              label={t("work.deliveryAmount")}
              value={params.lifting.amountMinor === null ? "" : minorToDollar(params.lifting.amountMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, amountMinor: dollarToMinor(v) } })}
            />
          ) : (
            <MoneyField
              label={t("work.liftingPerBagPrice")}
              value={params.lifting.pricePerBagMinor === null ? "" : minorToDollar(params.lifting.pricePerBagMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, pricePerBagMinor: dollarToMinor(v) } })}
            />
          )}
        </div>
      )}
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}

function MetricPlasterEditor({
  params,
  onParams,
}: {
  params: WorkParams & { kind: "PL"; unitSystem: "metric" };
  onParams: (p: WorkParams) => void;
}) {
  return (
    <div>
      <h3>{t("work.main")}</h3>
      <div className="field-grid">
        <NumField label={t("work.thicknessMm")} value={params.thicknessMm} onChange={(v) => onParams({ ...params, thicknessMm: v })} />
        <CountField label={t("work.layers")} value={params.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, layers: layers ?? 1 })} />
        <NumField label={t("work.rateKgM2Mm")} value={params.rateKgPerM2PerMm} onChange={(v) => onParams({ ...params, rateKgPerM2PerMm: v })} />
        <NumField label={t("work.bagKg")} value={params.bagKg} onChange={(v) => onParams({ ...params, bagKg: v })} />
        <NumField label={t("work.reservePct")} value={params.reservePct} onChange={(v) => onParams({ ...params, reservePct: v })} maxDecimals={2} />
        <NumField
          label={t("work.laborRateM2")}
          value={params.laborRatePerM2Minor === null ? "" : minorToDollar(params.laborRatePerM2Minor)}
          onChange={(v) => onParams({ ...params, laborRatePerM2Minor: dollarToMinor(v) })}
          maxDecimals={2}
        />
        <NumField label={t("work.laborCoef")} value={params.laborCoef} onChange={(v) => onParams({ ...params, laborCoef: v })} />
      </div>

      <h3>{t("work.primer")}</h3>
      <Toggle label={t("work.primer")} checked={params.primer.enabled} onChange={(enabled) => onParams({ ...params, primer: { ...params.primer, enabled } })} />
      {params.primer.enabled && (
        <div className="field-grid">
          <NumField label={t("work.primerRateL")} value={params.primer.rateLPerM2} onChange={(v) => onParams({ ...params, primer: { ...params.primer, rateLPerM2: v } })} />
          <CountField label={t("work.primerLayers")} value={params.primer.layers} min={1} max={LAYERS_MAX} onValue={(layers) => onParams({ ...params, primer: { ...params.primer, layers: layers ?? 1 } })} />
          <NumField label={t("work.primerPackL")} value={params.primer.packL} onChange={(v) => onParams({ ...params, primer: { ...params.primer, packL: v } })} />
        </div>
      )}

      <h3>{t("work.beacons")}</h3>
      <Toggle label={t("work.beacons")} checked={params.beacons.enabled} onChange={(enabled) => onParams({ ...params, beacons: { ...params.beacons, enabled } })} />
      {params.beacons.enabled && (
        <div className="field-grid">
          <NumField label={t("work.beaconStepM")} value={params.beacons.stepM} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, stepM: v } })} />
          <NumField label={t("work.beaconLengthM")} value={params.beacons.lengthM} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, lengthM: v } })} />
          <NumField label={t("work.reservePct")} value={params.beacons.reservePct} onChange={(v) => onParams({ ...params, beacons: { ...params.beacons, reservePct: v } })} maxDecimals={2} />
          <CountField
            label={t("work.beaconManual")}
            value={params.beacons.manualCount}
            max={LIMITS.DISCRETE_MAX}
            allowEmpty
            onValue={(manualCount) => onParams({ ...params, beacons: { ...params.beacons, manualCount } })}
          />
        </div>
      )}

      <h3>{t("work.mesh")}</h3>
      <Toggle label={t("work.mesh")} checked={params.mesh.enabled} onChange={(enabled) => onParams({ ...params, mesh: { ...params.mesh, enabled } })} />
      {params.mesh.enabled && (
        <div className="field-grid">
          <NumField label={t("work.reservePct")} value={params.mesh.reservePct} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, reservePct: v } })} maxDecimals={2} />
          <NumField label={t("work.meshRollM2")} value={params.mesh.rollAreaM2} onChange={(v) => onParams({ ...params, mesh: { ...params.mesh, rollAreaM2: v } })} />
        </div>
      )}

      <h3>{t("work.delivery")}</h3>
      <Toggle label={t("work.delivery")} checked={params.delivery.enabled} onChange={(enabled) => onParams({ ...params, delivery: { ...params.delivery, enabled } })} />
      {params.delivery.enabled && (
        <div className="field-grid">
          <MoneyField
            label={t("work.deliveryAmount")}
            value={params.delivery.amountMinor === null ? "" : minorToDollar(params.delivery.amountMinor)}
            onChange={(v) => onParams({ ...params, delivery: { ...params.delivery, amountMinor: dollarToMinor(v) } })}
          />
        </div>
      )}

      <h3>{t("work.lifting")}</h3>
      <Toggle label={t("work.lifting")} checked={params.lifting.enabled} onChange={(enabled) => onParams({ ...params, lifting: { ...params.lifting, enabled } })} />
      {params.lifting.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.lifting")}</span>
            <select
              value={params.lifting.mode}
              onChange={(e) => onParams({ ...params, lifting: { ...params.lifting, mode: e.target.value === "PER_BAG" ? "PER_BAG" : "FIXED" } })}
            >
              <option value="FIXED">{t("work.liftingFixed")}</option>
              <option value="PER_BAG">{t("work.liftingPerBag")}</option>
            </select>
          </label>
          {params.lifting.mode === "FIXED" ? (
            <MoneyField
              label={t("work.deliveryAmount")}
              value={params.lifting.amountMinor === null ? "" : minorToDollar(params.lifting.amountMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, amountMinor: dollarToMinor(v) } })}
            />
          ) : (
            <MoneyField
              label={t("work.liftingPerBagPrice")}
              value={params.lifting.pricePerBagMinor === null ? "" : minorToDollar(params.lifting.pricePerBagMinor)}
              onChange={(v) => onParams({ ...params, lifting: { ...params.lifting, pricePerBagMinor: dollarToMinor(v) } })}
            />
          )}
        </div>
      )}
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}

function TileEditor({ params, onParams }: { params: WorkParams & { kind: "TI" }; onParams: (p: WorkParams) => void }) {
  return params.unitSystem === "metric" ? (
    <MetricTileEditor params={params} onParams={onParams} />
  ) : (
    <ImperialTileEditor params={params} onParams={onParams} />
  );
}

function ImperialTileEditor({
  params,
  onParams,
}: {
  params: WorkParams & { kind: "TI"; unitSystem: "imperial" };
  onParams: (p: WorkParams) => void;
}) {
  const surfaceEditor = (key: "floor" | "walls", title: string) => {
    const s = params[key];
    const patch = (patch2: Partial<typeof s>) => onParams({ ...params, [key]: { ...s, ...patch2 } });
    return (
      <div>
        <h3>{title}</h3>
        <Toggle label={title} checked={s.enabled} onChange={(enabled) => patch({ enabled })} />
        {s.enabled && (
          <div className="field-grid">
            <NumField label={t("work.boxAreaFt2")} value={s.boxAreaFt2} onChange={(v) => patch({ boxAreaFt2: v })} />
            <NumField label={t("work.sideIn")} value={s.sideIn} onChange={(v) => patch({ sideIn: v })} />
            <NumField label={t("work.wastePct")} value={s.wastePct} onChange={(v) => patch({ wastePct: v })} maxDecimals={2} />
            <NumField label={t("work.laborRate")} value={s.laborRatePerSqftMinor === null ? "" : minorToDollar(s.laborRatePerSqftMinor)} onChange={(v) => patch({ laborRatePerSqftMinor: dollarToMinor(v) })} maxDecimals={2} />
          </div>
        )}
        {s.enabled && (
          <div>
            <Toggle label={t("work.glue")} checked={s.glueEnabled} onChange={(glueEnabled) => patch({ glueEnabled })} />
            {s.glueEnabled && (
              <div className="field-grid">
                <NumField label={t("work.glueRate")} value={s.glueRateLbPerFt2} onChange={(v) => patch({ glueRateLbPerFt2: v })} />
                <CountField label={t("work.glueLayers")} value={s.glueLayers} min={1} max={LAYERS_MAX} onValue={(glueLayers) => patch({ glueLayers: glueLayers ?? 1 })} />
                <NumField label={t("work.glueBagLb")} value={s.glueBagLb} onChange={(v) => patch({ glueBagLb: v })} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {surfaceEditor("floor", t("work.floor"))}
      {surfaceEditor("walls", t("work.walls"))}

      <h3>{t("work.grout")}</h3>
      <Toggle label={t("work.grout")} checked={params.grout.enabled} onChange={(enabled) => onParams({ ...params, grout: { ...params.grout, enabled } })} />
      {params.grout.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.grout")}</span>
            <select value={params.grout.mode} onChange={(e) => onParams({ ...params, grout: { ...params.grout, mode: e.target.value === "RATE" ? "RATE" : "GEO" } })}>
              <option value="GEO">{t("work.groutGeo")}</option>
              <option value="RATE">{t("work.groutRate")}</option>
            </select>
          </label>
          {params.grout.mode === "GEO" ? (
            <>
              <NumField label={t("work.jointWidthIn")} value={params.grout.jointWidthIn} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointWidthIn: v } })} />
              <NumField label={t("work.jointDepthIn")} value={params.grout.jointDepthIn} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointDepthIn: v } })} />
              <NumField label={t("work.yieldKgPerL")} value={params.grout.yieldKgPerL} onChange={(v) => onParams({ ...params, grout: { ...params.grout, yieldKgPerL: v } })} />
            </>
          ) : (
            <NumField label={t("work.groutRateKgM2")} value={params.grout.rateKgPerM2} onChange={(v) => onParams({ ...params, grout: { ...params.grout, rateKgPerM2: v } })} />
          )}
          <NumField label={t("work.groutPackLb")} value={params.grout.packLb} onChange={(v) => onParams({ ...params, grout: { ...params.grout, packLb: v } })} />
          <NumField label={t("work.reservePct")} value={params.grout.reservePct} onChange={(v) => onParams({ ...params, grout: { ...params.grout, reservePct: v } })} maxDecimals={2} />
        </div>
      )}

      <h3>{t("work.extras")}</h3>
      <div className="field-grid">
        <CountField label={`${t("work.holes")} — ${t("room.count")}`} value={params.extras.holesCount} max={LIMITS.DISCRETE_MAX} onValue={(holesCount) => onParams({ ...params, extras: { ...params.extras, holesCount: holesCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.holesPriceMinor === null ? "" : minorToDollar(params.extras.holesPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, holesPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.corners")} — ${t("room.count")}`} value={params.extras.cornersCount} max={LIMITS.DISCRETE_MAX} onValue={(cornersCount) => onParams({ ...params, extras: { ...params.extras, cornersCount: cornersCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cornersPriceMinor === null ? "" : minorToDollar(params.extras.cornersPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cornersPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.cuts")} — ${t("room.count")}`} value={params.extras.cutsCount} max={LIMITS.DISCRETE_MAX} onValue={(cutsCount) => onParams({ ...params, extras: { ...params.extras, cutsCount: cutsCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cutsPriceMinor === null ? "" : minorToDollar(params.extras.cutsPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cutsPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
      </div>
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}

function MetricTileEditor({
  params,
  onParams,
}: {
  params: WorkParams & { kind: "TI"; unitSystem: "metric" };
  onParams: (p: WorkParams) => void;
}) {
  const surfaceEditor = (key: "floor" | "walls", title: string) => {
    const s = params[key];
    const patch = (patch2: Partial<typeof s>) => onParams({ ...params, [key]: { ...s, ...patch2 } });
    return (
      <div>
        <h3>{title}</h3>
        <Toggle label={title} checked={s.enabled} onChange={(enabled) => patch({ enabled })} />
        {s.enabled && (
          <div className="field-grid">
            <NumField label={t("work.boxAreaM2")} value={s.boxAreaM2} onChange={(v) => patch({ boxAreaM2: v })} />
            <NumField label={t("work.sideMm")} value={s.sideMm} onChange={(v) => patch({ sideMm: v })} />
            <NumField label={t("work.wastePct")} value={s.wastePct} onChange={(v) => patch({ wastePct: v })} maxDecimals={2} />
            <NumField
              label={t("work.laborRateM2")}
              value={s.laborRatePerM2Minor === null ? "" : minorToDollar(s.laborRatePerM2Minor)}
              onChange={(v) => patch({ laborRatePerM2Minor: dollarToMinor(v) })}
              maxDecimals={2}
            />
          </div>
        )}
        {s.enabled && (
          <div>
            <Toggle label={t("work.glue")} checked={s.glueEnabled} onChange={(glueEnabled) => patch({ glueEnabled })} />
            {s.glueEnabled && (
              <div className="field-grid">
                <NumField label={t("work.glueRateKg")} value={s.glueRateKgPerM2} onChange={(v) => patch({ glueRateKgPerM2: v })} />
                <CountField label={t("work.glueLayers")} value={s.glueLayers} min={1} max={LAYERS_MAX} onValue={(glueLayers) => patch({ glueLayers: glueLayers ?? 1 })} />
                <NumField label={t("work.glueBagKg")} value={s.glueBagKg} onChange={(v) => patch({ glueBagKg: v })} />
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div>
      {surfaceEditor("floor", t("work.floor"))}
      {surfaceEditor("walls", t("work.walls"))}

      <h3>{t("work.grout")}</h3>
      <Toggle label={t("work.grout")} checked={params.grout.enabled} onChange={(enabled) => onParams({ ...params, grout: { ...params.grout, enabled } })} />
      {params.grout.enabled && (
        <div className="field-grid">
          <label className="field">
            <span className="field-label">{t("work.grout")}</span>
            <select value={params.grout.mode} onChange={(e) => onParams({ ...params, grout: { ...params.grout, mode: e.target.value === "RATE" ? "RATE" : "GEO" } })}>
              <option value="GEO">{t("work.groutGeo")}</option>
              <option value="RATE">{t("work.groutRate")}</option>
            </select>
          </label>
          {params.grout.mode === "GEO" ? (
            <>
              <NumField label={t("work.jointWidthMm")} value={params.grout.jointWidthMm} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointWidthMm: v } })} />
              <NumField label={t("work.jointDepthMm")} value={params.grout.jointDepthMm} onChange={(v) => onParams({ ...params, grout: { ...params.grout, jointDepthMm: v } })} />
              <NumField label={t("work.yieldKgPerL")} value={params.grout.yieldKgPerL} onChange={(v) => onParams({ ...params, grout: { ...params.grout, yieldKgPerL: v } })} />
            </>
          ) : (
            <NumField label={t("work.groutRateKgM2")} value={params.grout.rateKgPerM2} onChange={(v) => onParams({ ...params, grout: { ...params.grout, rateKgPerM2: v } })} />
          )}
          <NumField label={t("work.groutPackKg")} value={params.grout.packKg} onChange={(v) => onParams({ ...params, grout: { ...params.grout, packKg: v } })} />
          <NumField label={t("work.reservePct")} value={params.grout.reservePct} onChange={(v) => onParams({ ...params, grout: { ...params.grout, reservePct: v } })} maxDecimals={2} />
        </div>
      )}

      <h3>{t("work.extras")}</h3>
      <div className="field-grid">
        <CountField label={`${t("work.holes")} — ${t("room.count")}`} value={params.extras.holesCount} max={LIMITS.DISCRETE_MAX} onValue={(holesCount) => onParams({ ...params, extras: { ...params.extras, holesCount: holesCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.holesPriceMinor === null ? "" : minorToDollar(params.extras.holesPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, holesPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.corners")} — ${t("room.count")}`} value={params.extras.cornersCount} max={LIMITS.DISCRETE_MAX} onValue={(cornersCount) => onParams({ ...params, extras: { ...params.extras, cornersCount: cornersCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cornersPriceMinor === null ? "" : minorToDollar(params.extras.cornersPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cornersPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
        <CountField label={`${t("work.cuts")} — ${t("room.count")}`} value={params.extras.cutsCount} max={LIMITS.DISCRETE_MAX} onValue={(cutsCount) => onParams({ ...params, extras: { ...params.extras, cutsCount: cutsCount ?? 0 } })} />
        <NumField label={t("work.priceEach")} value={params.extras.cutsPriceMinor === null ? "" : minorToDollar(params.extras.cutsPriceMinor)} onChange={(v) => onParams({ ...params, extras: { ...params.extras, cutsPriceMinor: dollarToMinor(v) } })} maxDecimals={2} />
      </div>
      <p className="muted">{t("work.pricesNote")}</p>
    </div>
  );
}

/** Price input display via the shared bigint formatter — no float division. */
function minorToDollar(minor: number): string {
  return formatMinorPlain(BigInt(minor));
}

function dollarToMinor(raw: string): number | null {
  return raw.trim() === "" ? null : parseMoneyMinor(raw);
}
