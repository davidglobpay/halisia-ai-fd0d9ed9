import { describe, expect, it } from "vitest";
import {
  HEIGHT_BANDS,
  heightBandColor,
  neighbourhoodStats,
  parseKenyaPoint,
  parseLatLngText,
  parseNeighbourhoodRadius,
  tabletopScale,
} from "@/lib/neighbourhood-3d";
import type { NearbyBuilding } from "@/lib/site-context";

const b = (heightM: number, heightSource: NearbyBuilding["heightSource"]): NearbyBuilding => ({
  id: Math.round(heightM * 1000),
  ring: [],
  heightM,
  heightSource,
});

describe("neighbourhood 3D helpers", () => {
  it("snaps radius to the allowed choices", () => {
    expect(parseNeighbourhoodRadius(250)).toBe(250);
    expect(parseNeighbourhoodRadius("600")).toBe(500);
    expect(parseNeighbourhoodRadius(5000)).toBe(800);
    expect(parseNeighbourhoodRadius("x")).toBe(500);
  });

  it("accepts only points inside Kenya", () => {
    expect(parseKenyaPoint(-1.2864, 36.8172)).toEqual({ lat: -1.2864, lng: 36.8172 });
    expect(parseKenyaPoint(51.5, -0.12)).toBeNull();
    expect(parseLatLngText("-1.2864, 36.8172")).toEqual({ lat: -1.2864, lng: 36.8172 });
    expect(parseLatLngText("nairobi")).toBeNull();
  });

  it("colours by height band", () => {
    expect(heightBandColor(3)).toBe(HEIGHT_BANDS[0].color);
    expect(heightBandColor(15)).toBe(HEIGHT_BANDS[2].color);
    expect(heightBandColor(120)).toBe(HEIGHT_BANDS[4].color);
  });

  it("counts recorded and estimated heights, and only calls a recorded height the tallest", () => {
    const s = neighbourhoodStats([b(3, "default"), b(9, "levels"), b(45, "type"), b(30, "height")]);
    expect(s.total).toBe(4);
    expect(s.recorded).toBe(2);
    expect(s.estimated).toBe(2);
    expect(s.tallestM).toBe(30);
    expect(s.bands).toEqual([0, 1, 0, 1, 0]);
  });

  it("fits the neighbourhood on a tabletop", () => {
    expect(tabletopScale(500)).toBeCloseTo(0.0006);
  });
});
