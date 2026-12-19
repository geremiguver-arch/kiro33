/**
 * Regression (v7 stage A browser acceptance): the paint work group heading
 * read "Tiling Total" — workTitle mapped every non-plaster calculator to the
 * tile label. The paint calculator "PA" must label its group "Painting".
 */

// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import type { WorkRecord } from "../data/db";
import { workTitleOf } from "./screens/result-title";

function work(calculator: WorkRecord["calculator"]): WorkRecord {
  return {
    uuid: `w-${calculator}`,
    roomUuid: "r-1",
    calculator,
    params: {},
    position: 0,
    createdAt: 0,
    updatedAt: 0,
    manualEdits: [],
  } as unknown as WorkRecord;
}

describe("result work group titles", () => {
  it("labels the paint group Painting (was Tiling)", () => {
    expect(workTitleOf(work("PA"))).toBe("Painting");
  });

  it("keeps the plaster and tile labels", () => {
    expect(workTitleOf(work("PL"))).toBe("Plastering");
    expect(workTitleOf(work("TI"))).toBe("Tiling");
  });
});
