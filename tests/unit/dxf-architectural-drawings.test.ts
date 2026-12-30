import { describe, expect, it } from "vitest";

import {
  LAYERS,
  SHEETS,
  buildDrawingDxf,
  codeChecks,
  codeTally,
  isHabitable,
  drawingChecks,
  drawingQuantities,
  dxfScale,
  gridLines,
  wallSegments,
} from "@/lib/dxf-architectural-drawings";
import { DxfDocument, dxfText, num } from "@/lib/dxf-writer";
import { model, openingKind, type DrawingSetInput } from "@/lib/pdf-architectural-drawings";
// Recorded from buildSiteHouse in a browser: 3-bedroom gable, 2-bedroom flat,
// 1-bedroom mono-pitch, and two-high 40 ft containers.
import houses from "../fixtures/site-houses.json";

const input = (k: keyof typeof houses): DrawingSetInput =>
  ({
    ...(houses[k] as unknown as Omit<DrawingSetInput, "title" | "place" | "issued">),
    title: "Test house",
    place: "0.563000, 34.561000",
    issued: "30 Dec 2026",
  }) as DrawingSetInput;

/** Split DXF text into [code, value] pairs; throws on a malformed file. */
function pairs(dxf: string): Array<[number, string]> {
  const lines = dxf.split("\r\n");
  expect(lines[lines.length - 1]).toBe("");
  lines.pop();
  expect(lines.length % 2).toBe(0);
  const out: Array<[number, string]> = [];
  for (let i = 0; i < lines.length; i += 2) {
    const code = Number(lines[i]);
    expect(Number.isInteger(code)).toBe(true);
    out.push([code, lines[i + 1]]);
  }
  return out;
}

const KINDS = ["m3gable", "m2flat", "m1mono", "c40"] as const;

describe("DXF writer", () => {
  it("writes finite, short numbers and plain ASCII text", () => {
    expect(num(1.23456)).toBe("1.235");
    expect(num(-0.0001)).toBe("0");
    expect(() => num(Number.NaN)).toThrow();
    expect(dxfText("12.5 m² – 3 × 4")).toBe("12.5 m2 - 3 x 4");
  });

  it("closes every section and ends with EOF", () => {
    const d = new DxfDocument();
    d.addLayer({ name: "A-TEST", color: 3, lineType: "DASHED" });
    d.defineBlock("B1", (b) => b.line("A-TEST", [0, 0], [1, 1]));
    d.model.insert("A-TEST", "B1", [10, 10], 2, 2, 90);
    const p = pairs(d.toString());
    const zeros = p.filter(([c]) => c === 0).map(([, v]) => v);
    expect(zeros.filter((v) => v === "SECTION").length).toBe(
      zeros.filter((v) => v === "ENDSEC").length,
    );
    expect(zeros[zeros.length - 1]).toBe("EOF");
    expect(p).toContainEqual([1, "AC1009"]);
  });

  it("refuses layer and block names CAD programs reject", () => {
    const d = new DxfDocument();
    expect(() => d.addLayer({ name: "bad name", color: 1 })).toThrow();
    expect(() => d.defineBlock("bad/name", () => {})).toThrow();
  });
});

describe("drawing scale", () => {
  it("picks the largest standard scale that fits an A3 sheet", () => {
    // 28 m across 285 mm of paper fits at 1:100 (280 mm) but not 1:75.
    expect(dxfScale(28, 10)).toBe(100);
    expect(dxfScale(10, 8)).toBe(50);
  });
});

describe("editable drawing set", () => {
  for (const k of KINDS) {
    describe(k, () => {
      const o = input(k);
      const dxf = buildDrawingDxf(o);
      const p = pairs(dxf);
      const m = model(o);

      it("declares every named layer and only draws on declared layers", () => {
        const declared = new Set<string>(["0"]);
        let inLayerTable = false;
        for (let i = 0; i < p.length; i++) {
          if (p[i][0] === 2 && p[i][1] === "LAYER") inLayerTable = true;
          if (p[i][0] === 0 && p[i][1] === "ENDTAB") inLayerTable = false;
          if (inLayerTable && p[i][0] === 0 && p[i][1] === "LAYER") declared.add(p[i + 1][1]);
        }
        for (const l of LAYERS) expect(declared.has(l.name)).toBe(true);
        for (const [c, v] of p) if (c === 8) expect(declared.has(v)).toBe(true);
      });

      it("inserts one door or window block per opening", () => {
        let doors = 0;
        let windows = 0;
        for (const w of m.walls)
          for (const op of w.openings) {
            const kind = openingKind(w, op);
            if (kind === "door") doors++;
            if (kind === "window") windows++;
          }
        const inserts = p
          .filter(([c], i) => c === 2 && p[i - 2]?.[1] === "INSERT")
          .map(([, v]) => v);
        expect(inserts.filter((v) => v === "HAL-DOOR")).toHaveLength(doors);
        expect(inserts.filter((v) => v === "HAL-WINDOW")).toHaveLength(windows);
      });

      it(`frames ${SHEETS.length} sheets, each marked as a concept draft`, () => {
        const texts = p.filter(([c]) => c === 1).map(([, v]) => v);
        expect(texts.filter((t) => t === "CONCEPT DRAFT - NOT FOR CONSTRUCTION")).toHaveLength(
          SHEETS.length,
        );
        for (const s of SHEETS) expect(texts).toContain(s.no);
        expect(texts.some((t) => t.includes("FLOOR PLAN"))).toBe(true);
        expect(texts).toContain("ROOF PLAN");
        expect(texts).toContain("SOUTH ELEVATION");
        expect(texts).toContain("DOOR AND WINDOW SCHEDULE");
        expect(texts).toContain("SECTION A-A");
        expect(texts).toContain("SECTION B-B");
        expect(texts).toContain("FOUNDATION PLAN");
        expect(
          texts.some((t) => t.startsWith("INDICATIVE CHECKS: NATIONAL BUILDING CODE 2024")),
        ).toBe(true);
      });

      it("has only finite coordinates", () => {
        for (const [c, v] of p)
          if (c >= 10 && c <= 59) expect(Number.isFinite(Number(v))).toBe(true);
      });

      it("passes its own consistency checks", () => {
        for (const c of drawingChecks(o)) expect(c.passed, `${c.name}: ${c.detail}`).toBe(true);
      });

      it("measures sensible quantities", () => {
        const q = drawingQuantities(o);
        expect(q.floorAreaM2).toBeGreaterThan(10);
        expect(q.exteriorWallM).toBeGreaterThan(10);
        expect(q.netWallAreaM2).toBeLessThanOrEqual(q.grossWallAreaM2);
        if (m.masonry) expect(q.doors).toBeGreaterThan(0);
      });

      it("leaves no solid wall across an opening", () => {
        for (const w of m.walls) {
          const segs = wallSegments(w);
          for (const op of w.openings)
            for (const [a, b] of segs) {
              const overlap = Math.min(b, op.at + op.width / 2) - Math.max(a, op.at - op.width / 2);
              expect(overlap).toBeLessThan(0.001);
            }
        }
      });
    });
  }
});

describe("rooms outside the walls", () => {
  it("draws the outside stair but keeps it out of the floor area and the footprint check", () => {
    const o = input("c40");
    const stair = o.rooms.find((r) => /^outside/i.test(r.name));
    expect(stair).toBeDefined();
    const inside = o.rooms
      .filter((r) => r !== stair)
      .reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
    expect(drawingQuantities(o).floorAreaM2).toBeCloseTo(inside, 0);
    const c = drawingChecks(o).find((q) => q.name === "Every room lies inside the footprint");
    expect(c?.passed).toBe(true);
    expect(c?.detail).toContain("outside by design");
    expect(buildDrawingDxf(o)).toContain("OUTSIDE STAIR");
  });
});

describe("grid lines", () => {
  it("merges back-to-back walls into one grid line", () => {
    expect(gridLines([-0.025, 2.4, 0.025, -2.4])).toEqual([-2.4, -0.025, 2.4]);
  });
});

describe("indicative building code checks", () => {
  it("knows which rooms are habitable", () => {
    expect(isHabitable("Bedroom 2")).toBe(true);
    expect(isHabitable("Living / dining")).toBe(true);
    expect(isHabitable("Bathroom")).toBe(false);
    expect(isHabitable("Outside stair")).toBe(false);
    expect(isHabitable("Dressing / store")).toBe(false);
  });

  it("checks every habitable room against paragraphs 87(2), 93(1) and 143(1)", () => {
    const o = input("m3gable");
    const c = codeChecks(o);
    const habitable = o.rooms.filter((r) => isHabitable(r.name));
    for (const para of ["87(2)", "93(1)", "143(1)"])
      expect(c.filter((q) => q.para === para).length).toBeGreaterThanOrEqual(habitable.length);
    // The fixture's bedrooms are 15.9 m2: well above 7.0 m2.
    const bed = c.find((q) => q.item === "Bedroom 1" && q.rule === "Habitable room area");
    expect(bed?.status).toBe("meets");
    for (const q of c) expect(["meets", "below", "not assessed"]).toContain(q.status);
  });

  it("checks bathrooms (300(1), 301(1)) and window heads (165(2)(b))", () => {
    const c = codeChecks(input("m3gable"));
    expect(c.some((q) => q.para === "300(1)")).toBe(true);
    expect(c.some((q) => q.para === "301(1)")).toBe(true);
    expect(c.some((q) => q.para === "165(2)(b)")).toBe(true);
  });

  it("does not guess for containers, whose openings and inside height are not modelled", () => {
    const c = codeChecks(input("c40"));
    expect(c.filter((q) => q.para === "143(1)").every((q) => q.status === "not assessed")).toBe(
      true,
    );
    expect(c.filter((q) => q.para === "93(1)").every((q) => q.status === "not assessed")).toBe(
      true,
    );
    expect(c.some((q) => q.para === "203(1)")).toBe(true);
    const t = codeTally(c);
    expect(t.meets + t.below + t.notAssessed).toBe(c.length);
  });
});
