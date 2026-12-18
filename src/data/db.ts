/**
 * Dexie 4 schema, v1 — declared but not yet used by UI flows (stage 1
 * ships the schema only; TZ §7.2 DATA-01 guides the shape).
 *
 * IDs are UUID v4 strings; rev is a per-record monotonic integer; monetary
 * values persist as integer minor units; physical values as canonical
 * decimal strings or ExactQty {num, den} (TZ DATA-01).
 */

import Dexie, { type Table } from "dexie";
import type { ExactQty } from "../core/rational";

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

export interface RoomRecord {
  uuid: string;
  projectUuid: string;
  rev: number;
  name: string;
  order: number;
  lengthQty: ExactQty | string; // canonical decimal or exact quantity, metres
  widthQty: ExactQty | string;
  heightQty: ExactQty | string;
  panoramicWalls: string[]; // WallId[]
  openingGroups: unknown[]; // OpeningGroupInput[], schema-only at stage 1
  comment: string | null;
}

export interface WorkRecord {
  uuid: string;
  projectUuid: string;
  roomUuids: string[];
  rev: number;
  calculator: "PL"; // more kinds arrive at later stages
  params: Record<string, unknown>;
  manualEdits: unknown[];
  order: number;
}

export class SmetaMasterDb extends Dexie {
  projects!: Table<ProjectRecord, string>;
  rooms!: Table<RoomRecord, string>;
  works!: Table<WorkRecord, string>;

  constructor() {
    super("smetamaster");
    this.version(1).stores({
      projects: "uuid, updatedAt, name",
      rooms: "uuid, projectUuid, order",
      works: "uuid, projectUuid, order, roomUuids",
    });
  }
}

export const db = new SmetaMasterDb();
