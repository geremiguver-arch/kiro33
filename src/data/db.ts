/**
 * Dexie 4 schema. TZ §7.2 DATA-01 guides the shape; DATA §10/§11 the
 * persistence rules.
 *
 * IDs are UUID v4 strings; rev is a per-record monotonic integer; monetary
 * values persist as integer minor units (cents); physical values as
 * canonical decimal strings or ExactQty {num, den}.
 *
 * Version 2 adds the settings (contractor profile) and price list stores;
 * room and work records gain their typed payload fields used by the UI
 * (stage 3). Schema v1 stored the same tables with payload fields declared
 * `unknown` — no UI wrote them, so no migration of values is needed.
 *
 * Version 3 (v2 stage 1, TZ F-14/REG-DATA): the project snapshot carries the
 * full regional contract — region, currency, unit system, format locale,
 * tax type/mode/rate and the registry version it was copied from. Existing
 * US-only records are backfilled with the US profile defaults in the v3
 * upgrade; taxMode NONE is the pre-v3 behavior. Room and opening records
 * gain optional metric dimension fields (project unit system "metric");
 * the imperial fields stay untouched, so no room data migrates.
 *
 * Version 4 (v2 UX fixes): GEO-02 completion — opening groups gain the
 * persisted `confirmedOutsidePanorama` flag (backfilled false), and projects
 * gain the estimate `status` (PRELIMINARY | CONFIRMED), backfilled to the
 * pre-existing behavior PRELIMINARY. Non-indexed fields only, so no store
 * shape changes and no room/work data moves.
 *
 * Version 5 (v3 stage 1, data safety): soft delete — projects, rooms and
 * works gain the optional `deletedAt` timestamp (absent = alive). The trash
 * keeps records for 30 days before a hard purge. Non-indexed field, so no
 * store shape change and no upgrade pass is needed: legacy records without
 * the field read as alive.
 *
 * Version 6 (v4 stage 4): room templates — a new app-global store (a set of
 * works with their settings, reusable across projects). A new store is a
 * store-shape change, so the version bump is required; the upgrade creates
 * the empty store and touches no existing record. Price CSV import fields
 * (name/category/unit on price records) are non-indexed and ride along.
 *
 * Version 7 is NOT introduced for v5 stage 1: the demo build parameterizes
 * only the DATABASE NAME (src/demo.ts dbName() — "smetamaster-demo" vs
 * "smetamaster"), so demo and full never mix data while sharing every
 * migration untouched.
 */

import Dexie, { type Table } from "dexie";
import { dbName } from "../demo";
import type { EstimateGroupId } from "../core/calc";
import type { CurrencyCode, FormatLocale, RegionId, TaxMode, TaxType, UnitSystem } from "./regions";

/** Canonical length value: decimal string in the record's display unit. */
export type DimString = string;

/** Estimate review state (§9.2): PRELIMINARY until the user confirms it. */
export type ProjectStatus = "PRELIMINARY" | "CONFIRMED";

export interface ProjectRecord {
  uuid: string;
  rev: number;
  name: string;
  address: string | null;
  clientName: string | null;
  createdAt: string; // UTC ISO 8601
  updatedAt: string;
  /** Regional snapshot copied from the registry at creation (REG-DATA). */
  region: RegionId;
  currency: CurrencyCode;
  unitSystem: UnitSystem;
  formatLocale: FormatLocale;
  locale: string; // document locale, en-US default
  /** Tax profile snapshot (§6.2): never re-derived from language or address. */
  taxType: TaxType;
  taxMode: TaxMode;
  /** Document rate, field value 0..100 as decimal string; null = not set. */
  taxRatePct: string | null;
  regionProfileVersion: string;
  /** Explicit review state (v2): only a user action flips it to CONFIRMED. */
  status: ProjectStatus;
  /** Soft delete (v5): set while the record sits in the trash; absent = alive. */
  deletedAt?: string;
}

export interface OpeningGroupData {
  id: string;
  kind: "door" | "window";
  count: number;
  /** Width/height in inches (US quick entry), canonical decimal strings. */
  widthIn: DimString | null;
  heightIn: DimString | null;
  /** Width/height in metres (metric quick entry); absent on imperial groups. */
  widthM?: DimString | null;
  heightM?: DimString | null;
  wallId: "L1" | "L2" | "W1" | "W2" | null;
  /**
   * GEO-02: user confirmation that an unassigned group sits outside any
   * panorama. Absent/false keeps the geometry result preliminary.
   */
  confirmedOutsidePanorama?: boolean;
}

export interface RoomRecord {
  uuid: string;
  projectUuid: string;
  rev: number;
  name: string;
  order: number;
  /** Room dimensions in feet, canonical decimal strings (unit system imperial). */
  lengthFt: DimString;
  widthFt: DimString;
  heightFt: DimString;
  /** Room dimensions in metres (unit system metric); absent on imperial rooms. */
  lengthM?: DimString | null;
  widthM?: DimString | null;
  heightM?: DimString | null;
  panoramicWalls: string[]; // WallId[]
  openingGroups: OpeningGroupData[];
  comment: string | null;
  /** Soft delete (v5): set while the record sits in the trash; absent = alive. */
  deletedAt?: string;
}

/** Manual edits (F-11): stable slotKey within the work. */
export type ManualEditData =
  | {
      kind: "fix";
      slotKey: string;
      /** Replacement billed quantity, canonical decimal; null = keep. */
      qty: DimString | null;
      unit: string | null;
      /** Replacement unit price, integer minor units; null = keep. */
      unitPriceMinor: number | null;
    }
  | { kind: "suppress"; slotKey: string }
  | {
      kind: "manual";
      slotKey: string;
      label: string;
      groupId: EstimateGroupId;
      qty: DimString | null;
      unit: string;
      unitPriceMinor: number | null;
    };

export interface WorkRecord {
  uuid: string;
  projectUuid: string;
  roomUuids: string[];
  rev: number;
  /** Calculator kind; params JSON is typed per kind in workflow-params.
   * "PA" (paint, v4 stage 3) is params-only: the works store keeps its
   * indexes, so no Dexie schema change or upgrade pass is needed. */
  calculator: "PL" | "TI" | "PA";
  params: Record<string, unknown>; // typed per calculator, see workflow.ts
  manualEdits: ManualEditData[];
  /** Atomic recalc result snapshot (F-12): JSON of lines + summary + errors. */
  resultJson: string | null;
  order: number;
  /** Soft delete (v5): set while the record sits in the trash; absent = alive. */
  deletedAt?: string;
}

export interface PriceItemRecord {
  /** Stable catalog id, e.g. "plaster-mix-bag". */
  id: string;
  rev: number;
  /** Price in integer minor units (cents); user-editable (F-10). */
  priceMinor: number;
  updatedAt: string;
  /** Display name (v4 CSV import); catalog ids fall back to the i18n label. */
  name?: string;
  /** Free category tag from the CSV import (v4). */
  category?: string;
  /** Sale unit from the CSV import, e.g. "bag" (v4). */
  unit?: string;
}

/** One work of a room template (v4 stage 4): the same payload a WorkRecord
 * carries, minus the project/room identity and the result snapshot. */
export interface RoomTemplateWork {
  /** Unique within the template; a fresh workUuid is minted on apply. */
  workUuid: string;
  calculator: "PL" | "TI" | "PA";
  params: Record<string, unknown>;
  manualEdits: ManualEditData[];
  order: number;
}

/**
 * Room template (v4 stage 4): a named set of works with their settings,
 * reusable across projects. App-global (not project-scoped). The trash does
 * NOT touch templates — projects/rooms soft-delete as records, while a
 * template is a reusable definition without estimate data; a delete button
 * removes it permanently (documented in SPEC.md, v4 stage 4).
 */
export interface RoomTemplateRecord {
  uuid: string;
  rev: number;
  name: string;
  createdAt: string;
  updatedAt: string;
  /** Unit system the params were authored in; apply warns on a mismatch. */
  unitSystem: UnitSystem;
  works: RoomTemplateWork[];
}

export interface SettingsRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface ContractorProfile {
  name: string;
  phone: string;
  email: string;
}

export class SmetaMasterDb extends Dexie {
  projects!: Table<ProjectRecord, string>;
  rooms!: Table<RoomRecord, string>;
  works!: Table<WorkRecord, string>;
  priceList!: Table<PriceItemRecord, string>;
  settings!: Table<SettingsRecord, string>;
  roomTemplates!: Table<RoomTemplateRecord, string>;

  constructor() {
    // v5 stage 1: the name is build-parameterized — demo and full data stay apart.
    super(dbName());
    this.version(1).stores({
      projects: "uuid, updatedAt, name",
      rooms: "uuid, projectUuid, order",
      works: "uuid, projectUuid, order, roomUuids",
    });
    this.version(2).stores({
      projects: "uuid, updatedAt, name",
      rooms: "uuid, projectUuid, order",
      works: "uuid, projectUuid, order, roomUuids",
      priceList: "id",
      settings: "key",
    });
    // v3 (v2 stage 1): backfill the regional/tax snapshot on existing projects.
    // No store shape change — only non-indexed fields, so an upgrade suffices.
    this.version(3)
      .stores({
        projects: "uuid, updatedAt, name",
        rooms: "uuid, projectUuid, order",
        works: "uuid, projectUuid, order, roomUuids",
        priceList: "id",
        settings: "key",
      })
      .upgrade(async (tx) => {
        const projects = tx.table("projects");
        await projects.toCollection().modify((project: Record<string, unknown>) => {
          if (project["taxType"] === undefined) project["taxType"] = "SALES_TAX";
          if (project["taxMode"] === undefined) project["taxMode"] = "NONE";
          if (project["taxRatePct"] === undefined) project["taxRatePct"] = null;
          if (project["regionProfileVersion"] === undefined) project["regionProfileVersion"] = "1.0.0";
        });
      });
    // v4 (v2): GEO-02 confirmation flag on opening groups and the
    // explicit project estimate status. Non-indexed fields — upgrade only.
    this.version(4)
      .stores({
        projects: "uuid, updatedAt, name",
        rooms: "uuid, projectUuid, order",
        works: "uuid, projectUuid, order, roomUuids",
        priceList: "id",
        settings: "key",
      })
      .upgrade(async (tx) => {
        await tx
          .table("rooms")
          .toCollection()
          .modify((room: Record<string, unknown>) => {
            const groups = room["openingGroups"];
            if (Array.isArray(groups)) {
              room["openingGroups"] = groups.map((g: Record<string, unknown>) => ({
                ...g,
                confirmedOutsidePanorama: g["confirmedOutsidePanorama"] === true,
              }));
            }
          });
        await tx
          .table("projects")
          .toCollection()
          .modify((project: Record<string, unknown>) => {
            if (project["status"] === undefined) project["status"] = "PRELIMINARY";
          });
      });
    // v5 (v3 stage 1): soft delete. `deletedAt` is non-indexed on projects,
    // rooms and works — the store shape is unchanged, so an upgrade pass is
    // unnecessary: records without the field read as alive.
    this.version(5).stores({
      projects: "uuid, updatedAt, name",
      rooms: "uuid, projectUuid, order",
      works: "uuid, projectUuid, order, roomUuids",
      priceList: "id",
      settings: "key",
    });
    // v6 (v4 stage 4): room templates — a NEW store, so the version bump is
    // required. The store declares only its primary key; the upgrade pass
    // exists to create it cleanly and touch nothing else.
    this.version(6)
      .stores({
        projects: "uuid, updatedAt, name",
        rooms: "uuid, projectUuid, order",
        works: "uuid, projectUuid, order, roomUuids",
        priceList: "id",
        settings: "key",
        roomTemplates: "uuid",
      })
      .upgrade(async () => {
        // Empty by definition: the store did not exist before v6.
      });
  }
}

export const db = new SmetaMasterDb();
