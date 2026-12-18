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
 */

import Dexie, { type Table } from "dexie";
import type { EstimateGroupId } from "../core/calc";

/** Canonical length value: decimal string in the record's display unit. */
export type DimString = string;

export interface ProjectRecord {
  uuid: string;
  rev: number;
  name: string;
  address: string | null;
  clientName: string | null;
  createdAt: string; // UTC ISO 8601
  updatedAt: string;
  region: "US";
  currency: "USD";
  unitSystem: "imperial";
  formatLocale: "en-US";
  locale: string; // document locale, en-US default
}

export interface OpeningGroupData {
  id: string;
  kind: "door" | "window";
  count: number;
  /** Width/height in inches (US quick entry), canonical decimal strings. */
  widthIn: DimString | null;
  heightIn: DimString | null;
  wallId: "L1" | "L2" | "W1" | "W2" | null;
}

export interface RoomRecord {
  uuid: string;
  projectUuid: string;
  rev: number;
  name: string;
  order: number;
  /** Room dimensions in feet, canonical decimal strings. */
  lengthFt: DimString;
  widthFt: DimString;
  heightFt: DimString;
  panoramicWalls: string[]; // WallId[]
  openingGroups: OpeningGroupData[];
  comment: string | null;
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
  calculator: "PL" | "TI";
  params: Record<string, unknown>; // typed per calculator, see workflow.ts
  manualEdits: ManualEditData[];
  /** Atomic recalc result snapshot (F-12): JSON of lines + summary + errors. */
  resultJson: string | null;
  order: number;
}

export interface PriceItemRecord {
  /** Stable catalog id, e.g. "plaster-mix-bag". */
  id: string;
  rev: number;
  /** Price in integer minor units (cents); user-editable (F-10). */
  priceMinor: number;
  updatedAt: string;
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

  constructor() {
    super("smetamaster");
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
  }
}

export const db = new SmetaMasterDb();
