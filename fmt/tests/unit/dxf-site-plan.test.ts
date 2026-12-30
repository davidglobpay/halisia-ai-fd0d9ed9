import { describe, expect, it } from "vitest";

import {
  NOT_COVERED,
  SHEETS,
  SITE_SHEET,
  architectBrief,
  buildDrawingDxf,
  sheetList,
  siteGaps,
  type DxfDrawingInput,
  type PlotOnSite,
} from "@/lib/dxf-architectural-drawings";
import {
  parsePlot,
  parseSiteParams,
  siteModeSearch,
} from "@/components/halisia/model-lab/site/site-params";
import type { DrawingSetInput } from "@/lib/pdf-architectural-drawings";
import houses from "../fixtures/site-houses.json";

const base = (k: keyof typeof houses): DrawingSetInput =>
  ({
    ...(houses[k] as unknown as Omit<DrawingSetInput, "title" | "place" | "issued">),
    title: "Test house",
    place: "-1.583568, 36.918865",
    issued: "30 Dec 2026",
  }) as DrawingSetInput;

const PLOT: PlotOnSite = {
  widthM: 15.24,
  depthM: 30.48,
  rotationDeg: 0,
  houseX: 0,
  houseZ: -3,
  houseRotationDeg: 0,
};

const texts = (dxf: string) => {
  const l = dxf.split("\r\n");
  const out: string[] = [];
  for (let i = 0; i + 1 < l.length; i += 2) if (l[i].trim() === "1") out.push(l[i + 1]);
  return out;
};

const ground = (o: DrawingSetInput) => {
  const g = o.outlines.filter((r) => r.level === 0);
  return {
    x: Math.max(...g.map((r) => r.x1)) - Math.min(...g.map((r) => r.x0)),
    z: Math.max(...g.map((r) => r.z1)) - Math.min(...g.map((r) => r.z0)),
    minZ: Math.min(...g.map((r) => r.z0)),
  };
};

describe("site plan sheet", () => {
  it("is added after A-102 only when a plot is given", () => {
    const o = base("m3gable");
    expect(sheetList(o).map((s) => s.no)).toEqual(SHEETS.map((s) => s.no));
    const withPlot = sheetList({ ...o, plot: PLOT }).map((s) => s.no);
    expect(withPlot[3]).toBe(SITE_SHEET.no);
    expect(withPlot).toHaveLength(SHEETS.length + 1);
  });

  it("draws the plot, the road side, the gaps and the not-a-survey notes", () => {
    const o: DxfDrawingInput = { ...base("m3gable"), plot: PLOT };
    const dxf = buildDrawingDxf(o);
    const t = texts(dxf);
    expect(t).toContain(SITE_SHEET.no);
    expect(t.some((s) => s.startsWith("ROAD SIDE"))).toBe(true);
    expect(t.some((s) => s.includes("CHOSEN, NOT SURVEYED"))).toBe(true);
    expect(t.some((s) => s.includes("not from a survey or the land registry"))).toBe(true);
    for (const k of ["FRONT", "BACK", "LEFT", "RIGHT"])
      expect(t.some((s) => s.startsWith(`${k} `) && s.endsWith(" m"))).toBe(true);
    expect(dxf).toContain("C-PLOT");
    expect(t).toContain(`${SHEETS.length + 1} of ${SHEETS.length + 1}`);
  });

  it("measures gaps that add up to the plot size when the house is square to it", () => {
    for (const k of ["m3gable", "m2flat", "m1mono"] as const) {
      const o = base(k);
      const g = siteGaps({ ...o, plot: PLOT });
      expect(g).not.toBeNull();
      if (!g) continue;
      const f = ground(o);
      expect(Math.abs(g.left + g.right + f.x - PLOT.widthM)).toBeLessThan(0.11);
      expect(Math.abs(g.front + g.back + f.z - PLOT.depthM)).toBeLessThan(0.11);
      expect(Math.abs(g.front - (PLOT.depthM / 2 + PLOT.houseZ + f.minZ))).toBeLessThan(0.06);
      expect(g.inside).toBe(true);
      expect(g.coveragePct).toBeGreaterThan(0);
    }
  });

  it("swaps the house's width and depth when it is turned 90 degrees", () => {
    const o = base("m3gable");
    const g = siteGaps({ ...o, plot: { ...PLOT, houseZ: 0, houseRotationDeg: 90 } });
    const f = ground(o);
    expect(g && Math.abs(g.left + g.right + f.z - PLOT.widthM)).toBeLessThan(0.11);
    expect(g && Math.abs(g.front + g.back + f.x - PLOT.depthM)).toBeLessThan(0.11);
  });

  it("reports a house that crosses the plot edge", () => {
    const o: DxfDrawingInput = { ...base("m3gable"), plot: { ...PLOT, houseX: 9 } };
    expect(siteGaps(o)?.inside).toBe(false);
    expect(texts(buildDrawingDxf(o)).some((s) => s.includes("CROSSES THE PLOT EDGE"))).toBe(true);
  });

  it("draws a turned plot with finite coordinates", () => {
    const dxf = buildDrawingDxf({
      ...base("c40"),
      plot: { ...PLOT, rotationDeg: 23, houseRotationDeg: 31, houseX: 1.5 },
    });
    expect(dxf).not.toMatch(/NaN|Infinity/);
  });
});

describe("architect hand-off", () => {
  it("adds the review sheet with a checklist and sign-off", () => {
    const t = texts(buildDrawingDxf(base("m3gable")));
    expect(t).toContain("A-603");
    expect(t).toContain("REVIEW CHECKLIST");
    expect(t).toContain("Registration no. (BORAQS)");
  });

  it("writes a brief from the drawing, flagging below-code items and what is not covered", () => {
    const b = architectBrief({ ...base("m3gable"), plot: PLOT });
    expect(b).toContain("Concept draft, not for construction");
    expect(b).toContain("A-103");
    expect(b).toContain("not surveyed");
    expect(b).toMatch(/\d+ meet, \d+ below, \d+ not assessed/);
    for (const l of NOT_COVERED) expect(b).toContain(l);
    expect(b).not.toMatch(/NaN|undefined/);
  });
});

describe("plot hand-off from Plot Planner", () => {
  it("round-trips through the link", () => {
    const s = siteModeSearch("3br", "masonry_stone", { lat: -1.5, lng: 36.9 }, null, {
      ...PLOT,
      rotationDeg: 12.345,
    });
    expect(s.pw).toBe("15.24");
    expect(s.pr).toBe("12.35");
    expect(parseSiteParams(s)?.plot).toEqual({ ...PLOT, rotationDeg: 12.35 });
  });

  it("ignores a missing or silly plot size", () => {
    expect(parseSiteParams({ type: "3br_masonry_stone" })?.plot).toBeNull();
    expect(parsePlot({ pw: "15" })).toBeNull();
    expect(parsePlot({ pw: "1", pd: "30" })).toBeNull();
    expect(parsePlot({ pw: "15", pd: "abc" })).toBeNull();
    expect(parsePlot({ pw: "15", pd: "30", pr: "9999" })?.rotationDeg).toBe(0);
  });
});
