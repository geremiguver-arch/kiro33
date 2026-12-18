import { describe, expect, it } from "vitest";
import { computeRoomGeometry, openingGroupAreaM2 } from "./geometry";
import { fromDecimalString, toDecimalString } from "./rational";

const M = fromDecimalString;

/** GEO-T01: 4.5×6×2.65 m; two doors 0.9×2.1, one window 2×1.5; no panorama. */
function geoT01Input() {
  return {
    lengthM: M("4.5"),
    widthM: M("6"),
    heightM: M("2.65"),
    openingGroups: [
      { id: "doors", kind: "door" as const, count: 2, widthM: M("0.9"), heightM: M("2.1") },
      { id: "window", kind: "window" as const, count: 1, widthM: M("2"), heightM: M("1.5") },
    ],
  };
}

describe("GEO-T01", () => {
  it("55.65 − 3.78 − 3.00 = 48.87 m²; floor 27 m²", () => {
    const g = computeRoomGeometry(geoT01Input());
    expect(toDecimalString(g.wallGrossM2)).toBe("55.65");
    expect(toDecimalString(g.openingsDeductedM2)).toBe("6.78");
    expect(toDecimalString(g.wallNetM2)).toBe("48.87");
    expect(toDecimalString(g.floorM2)).toBe("27");
    expect(g.warnings).toHaveLength(0);
    expect(g.preliminary).toBe(false);
  });
});

describe("GEO-T02", () => {
  it("panorama 4 m: 54 − 10.8 = 43.2 / panorama 6 m: 54 − 16.2 = 37.8; floor 24", () => {
    const base = { lengthM: M("4"), widthM: M("6"), heightM: M("2.7") };
    const g4 = computeRoomGeometry({ ...base, panoramicWalls: ["L1"] });
    expect(toDecimalString(g4.wallGrossM2)).toBe("54");
    expect(toDecimalString(g4.panoramaM2)).toBe("10.8");
    expect(toDecimalString(g4.wallNetM2)).toBe("43.2");
    expect(toDecimalString(g4.floorM2)).toBe("24");

    const g6 = computeRoomGeometry({ ...base, panoramicWalls: ["W1"] });
    expect(toDecimalString(g6.panoramaM2)).toBe("16.2");
    expect(toDecimalString(g6.wallNetM2)).toBe("37.8");
  });
});

describe("GEO-T03", () => {
  it("room of T02, panorama 4 m, two doors and a window on other walls → 36.42", () => {
    const g = computeRoomGeometry({
      lengthM: M("4"),
      widthM: M("6"),
      heightM: M("2.7"),
      panoramicWalls: ["L1"],
      openingGroups: [
        { id: "doors", kind: "door" as const, count: 2, widthM: M("0.9"), heightM: M("2.1"), wallId: "L2" },
        { id: "window", kind: "window" as const, count: 1, widthM: M("2"), heightM: M("1.5"), wallId: "W1" },
      ],
    });
    expect(toDecimalString(g.wallNetM2)).toBe("36.42");
  });

  it("a door additionally placed on the panorama changes nothing", () => {
    const g = computeRoomGeometry({
      lengthM: M("4"),
      widthM: M("6"),
      heightM: M("2.7"),
      panoramicWalls: ["L1"],
      openingGroups: [
        { id: "doors", kind: "door" as const, count: 2, widthM: M("0.9"), heightM: M("2.1"), wallId: "L2" },
        { id: "window", kind: "window" as const, count: 1, widthM: M("2"), heightM: M("1.5"), wallId: "W1" },
        { id: "pano-door", kind: "door" as const, count: 1, widthM: M("0.9"), heightM: M("2.1"), wallId: "L1" },
      ],
    });
    expect(toDecimalString(g.wallNetM2)).toBe("36.42");
    expect(g.warnings.some((w) => w.code === "PANORAMIC_OPENING_IGNORED")).toBe(true);
  });
});

describe("GEO-T04", () => {
  it("4×6×2.7, no windows/panorama, three standard doors → 54 − 5.67 = 48.33", () => {
    const g = computeRoomGeometry({
      lengthM: M("4"),
      widthM: M("6"),
      heightM: M("2.7"),
      openingGroups: [
        { id: "doors", kind: "door" as const, count: 3, widthM: M("0.9"), heightM: M("2.1") },
      ],
    });
    expect(toDecimalString(g.openingsDeductedM2)).toBe("5.67");
    expect(toDecimalString(g.wallNetM2)).toBe("48.33");
  });

  it("all four walls panoramic without ordinary openings → net 0", () => {
    const g = computeRoomGeometry({
      lengthM: M("4"),
      widthM: M("6"),
      heightM: M("2.7"),
      panoramicWalls: ["L1", "L2", "W1", "W2"],
    });
    expect(toDecimalString(g.wallNetM2)).toBe("0");
    expect(g.warnings.some((w) => w.code === "NO_WALL_SURFACE")).toBe(true);
  });
});

describe("GEO-T05", () => {
  it("1×1×1 m, no panorama, two windows 2×1.5 in quick entry → gross 4, deduction 6, rawNet −2, net 0, OPENINGS_EXCEED_AREA", () => {
    const g = computeRoomGeometry({
      lengthM: M("1"),
      widthM: M("1"),
      heightM: M("1"),
      openingGroups: [
        { id: "windows", kind: "window" as const, count: 2, widthM: M("2"), heightM: M("1.5") },
      ],
    });
    expect(toDecimalString(g.wallGrossM2)).toBe("4");
    expect(toDecimalString(g.openingsDeductedM2)).toBe("6");
    expect(toDecimalString(g.rawNetM2)).toBe("-2");
    expect(toDecimalString(g.wallNetM2)).toBe("0");
    expect(g.warnings.some((w) => w.code === "OPENINGS_EXCEED_AREA")).toBe(true);
  });
});

describe("opening group helpers", () => {
  it("a zero-count group needs no sizes and contributes nothing", () => {
    const area = openingGroupAreaM2({ id: "g", kind: "door", count: 0 });
    expect(area.n).toBe(0n);
  });

  it("a wall dimension out of range is reported, not thrown away (N-03)", () => {
    const g = computeRoomGeometry({ lengthM: M("1001"), widthM: M("6"), heightM: M("2.7") });
    expect(g.warnings.some((w) => w.code === "DIMENSION_OUT_OF_RANGE")).toBe(true);
  });

  it("fractional counts are rejected (N-03)", () => {
    const g = computeRoomGeometry({
      lengthM: M("4"),
      widthM: M("6"),
      heightM: M("2.7"),
      openingGroups: [{ id: "bad", kind: "door", count: 1.5, widthM: M("0.9"), heightM: M("2.1") }],
    });
    expect(g.warnings.some((w) => w.code === "COUNT_OUT_OF_RANGE")).toBe(true);
  });

  it("unassigned openings with panorama are preliminary until confirmed (GEO-02)", () => {
    const base = {
      lengthM: M("4"),
      widthM: M("6"),
      heightM: M("2.7"),
      panoramicWalls: ["L1"] as const,
      openingGroups: [
        { id: "win", kind: "window" as const, count: 1, widthM: M("1"), heightM: M("1") },
      ],
    };
    const prelim = computeRoomGeometry(base);
    expect(prelim.preliminary).toBe(true);

    const confirmed = computeRoomGeometry({
      ...base,
      openingGroups: [{ ...base.openingGroups[0]!, confirmedOutsidePanorama: true }],
    });
    expect(confirmed.preliminary).toBe(false);
    // Deduction still applies after confirmation.
    expect(toDecimalString(confirmed.wallNetM2)).toBe("42.2");
  });
});

describe("panorama across unit systems", () => {
  it("a 12 ft panorama wall equals 3.6576 m exactly (N-01 factor)", () => {
    const g = computeRoomGeometry({
      lengthM: fromDecimalString("3.6576"), // exactly 12 ft
      widthM: fromDecimalString("3.048"),
      heightM: fromDecimalString("2.4384"), // exactly 8 ft
      panoramicWalls: ["L1"],
    });
    // 3.6576 × 2.4384, the exact decimal of 12 ft × 8 ft.
    expect(toDecimalString(g.panoramaM2)).toBe("8.91869184");
  });
});
