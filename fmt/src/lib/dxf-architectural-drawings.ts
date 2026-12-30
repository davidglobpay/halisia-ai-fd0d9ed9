/**
 * Editable CAD drawing set (DXF) for the 3D concept house on the site.
 *
 * Drawn from exactly the same model as the PDF drawing set
 * (`pdf-architectural-drawings.ts`): the same walls, doors, windows, rooms,
 * roof form and heights, so the CAD file and the PDF never disagree. The
 * difference is that every line here is editable in AutoCAD, BricsCAD,
 * DraftSight, LibreCAD, QCAD or FreeCAD: walls, doors, windows, rooms,
 * dimensions and notes sit on separate named layers; doors and windows are
 * reusable blocks; the drawing is at 1:1 in millimetres.
 *
 * Six sheets sit side by side in model space, each in an A3 frame at its
 * printing scale: A-000 cover and checks, A-101 floor plan, A-102 roof
 * plan, A-201 and A-202 elevations, A-601 schedules and quantities.
 *
 * It is a concept draft. Every sheet says so on its face, and the cover
 * lists what was checked (the drawing agrees with itself) and what was not
 * (building code, zoning, structure, survey). A dimensioned CAD file looks
 * authoritative, so the limit has to travel with the file.
 */
import type {
  DrawnOpening,
  DrawnWall,
  PlanRect,
} from "@/components/halisia/model-lab/site/site-house";
import {
  TYPICAL,
  cutWalls,
  faceU,
  model,
  openingKind,
  openingSchedule,
  roofProfile,
  sectionAX,
  sectionBZ,
  type DrawingSetInput,
  type Face,
  type Model,
  type ScheduleItem,
} from "@/lib/pdf-architectural-drawings";
import { DxfDocument, type DxfEntities, type TextAlign } from "@/lib/dxf-writer";
import type { PlotOnSite } from "@/components/halisia/model-lab/site/site-params";

export type { PlotOnSite };

type Pt = [number, number];

/* ----------------------------------------------------------------- layers */

export const LAYERS = [
  { name: "A-WALL-EXT", color: 7, desc: "Outside walls, cut at 1.2 m" },
  { name: "A-WALL-INT", color: 8, desc: "Inside walls and partitions" },
  { name: "A-WALL-HIDN", color: 8, lineType: "HIDDEN", desc: "Walls below the roof (roof plan)" },
  { name: "A-DOOR", color: 4, desc: "Door blocks: leaf and swing" },
  { name: "A-GLAZ", color: 5, desc: "Window blocks and glazing" },
  { name: "A-OPNG", color: 8, lineType: "DASHED", desc: "Open archways in inside walls" },
  { name: "A-AREA-IDEN", color: 3, desc: "Room names, areas and sizes" },
  { name: "A-ANNO-DIMS", color: 1, desc: "Dimension chains (millimetres)" },
  { name: "A-ANNO-TAGS", color: 6, desc: "Door and window marks (D1, W1...)" },
  { name: "A-ANNO-NOTE", color: 7, desc: "Notes, levels and view titles" },
  { name: "A-GRID", color: 8, lineType: "CENTER", desc: "Grid lines and bubbles" },
  { name: "A-SECT-MARK", color: 1, lineType: "CENTER", desc: "Section cut lines A-A and B-B" },
  { name: "A-UPPR", color: 8, lineType: "DASHED", desc: "Upper level above (stacked units)" },
  { name: "A-ELEV", color: 7, desc: "Elevation outlines" },
  { name: "A-ELEV-OPNG", color: 5, desc: "Doors and windows on elevations" },
  { name: "A-ROOF", color: 2, desc: "Roof edges, ridges and hips" },
  { name: "A-GRND", color: 32, desc: "Ground line" },
  { name: "A-SCHD", color: 7, desc: "Schedules and quantity tables" },
  { name: "A-FNDN", color: 34, lineType: "HIDDEN", desc: "Footings, pads and ground beams" },
  { name: "A-SECT-FILL", color: 8, desc: "Slab, hardcore and fill in sections" },
  {
    name: "C-PLOT",
    color: 3,
    lineType: "DASHED",
    desc: "Plot outline from Plot Planner (not a survey)",
  },
  { name: "A-TTLB", color: 7, desc: "Sheet frames and title blocks" },
] as const;

/* ----------------------------------------------------------------- sheets */

/** A3 landscape paper, millimetres. */
const PAPER = { w: 420, h: 297, margin: 10, tb: 105 };
/** Drawable box on paper, left of the title block. */
const AREA = { x: 15, y: 15, w: PAPER.w - PAPER.tb - 30, h: PAPER.h - 30 };
const SCALES = [50, 75, 100, 125, 150, 200, 250, 500] as const;

/** Largest standard scale at which `wM` × `hM` metres fit in `bw` × `bh` paper millimetres. */
export function dxfScale(wM: number, hM: number, bw = AREA.w, bh = AREA.h): number {
  for (const s of SCALES) if ((wM * 1000) / s <= bw && (hM * 1000) / s <= bh) return s;
  return 1000;
}

export const SHEETS = [
  { no: "A-000", title: "Cover, sheet list and checks" },
  { no: "A-101", title: "Floor plan" },
  { no: "A-102", title: "Roof plan" },
  { no: "A-201", title: "Elevations: south and north" },
  { no: "A-202", title: "Elevations: east and west" },
  { no: "A-301", title: "Sections A-A and B-B" },
  { no: "A-401", title: "Foundation plan" },
  { no: "A-601", title: "Door, window and room schedules; quantities" },
  { no: "A-602", title: "Indicative building code checks" },
  { no: "A-603", title: "Review notes and sign-off for the architect" },
] as const;

/** Added after A-102 when the house comes with its plot from Plot Planner. */
export const SITE_SHEET = { no: "A-103", title: "Site plan: the house on its plot" } as const;

type SheetDef = { no: string; title: string };

export type DxfDrawingInput = DrawingSetInput & { plot?: PlotOnSite | null };

/** The sheets this drawing set holds, in order. */
export function sheetList(o: DxfDrawingInput): SheetDef[] {
  const out: SheetDef[] = [...SHEETS];
  if (o.plot) out.splice(3, 0, SITE_SHEET);
  return out;
}

const LIMIT = [
  "CONCEPT DRAFT - NOT FOR CONSTRUCTION",
  "Drawn by HALISIA from the 3D concept house.",
  "Needs a registered architect's design and",
  "county approval before any building work.",
  "Not a survey: no legal boundary is shown.",
];

type Sheet = {
  e: DxfEntities;
  /** Paper millimetres to drawing millimetres. */
  s: number;
  /** Lower-left corner of the sheet in model space. */
  ox: number;
  oy: number;
  /** Map paper millimetres (from the sheet's lower left) to model space. */
  p: (x: number, y: number) => Pt;
  text: (layer: string, t: string, x: number, y: number, size?: number, align?: TextAlign) => void;
};

function frame(
  doc: DxfDocument,
  ox: number,
  s: number,
  no: string,
  title: string,
  o: DrawingSetInput,
  index: number,
  count: number,
): Sheet {
  const e = doc.model;
  const oy = 0;
  const p = (x: number, y: number): Pt => [ox + x * s, oy + y * s];
  const text = (
    layer: string,
    t: string,
    x: number,
    y: number,
    size = 2.5,
    align: TextAlign = "left",
  ) => e.text(layer, t, p(x, y), size * s, align);
  const T = "A-TTLB";
  const W = PAPER.w;
  const H = PAPER.h;
  const M = PAPER.margin;
  e.rect(T, ...p(0, 0), ...p(W, H));
  e.rect(T, ...p(M, M), ...p(W - M, H - M));
  const tx = W - M - PAPER.tb;
  e.line(T, p(tx, M), p(tx, H - M));
  // Title block rows, top down.
  let y = H - M - 12;
  text(T, "HALISIA.AI", tx + 5, y, 6);
  y -= 7;
  text(T, "Land to living", tx + 5, y, 2.5);
  y -= 6;
  e.line(T, p(tx, y), p(W - M, y));
  y -= 7;
  text(T, "PROJECT", tx + 5, y, 2);
  y -= 6;
  text(T, o.title, tx + 5, y, 3.2);
  if (o.place) {
    y -= 5;
    text(T, `Site point: ${o.place}`, tx + 5, y, 2.2);
  }
  y -= 7;
  e.line(T, p(tx, y), p(W - M, y));
  y -= 7;
  text(T, "SHEET", tx + 5, y, 2);
  y -= 9;
  text(T, no, tx + 5, y, 7);
  text(T, `${index + 1} of ${count}`, W - M - 5, y, 2.5, "right");
  y -= 7;
  text(T, title, tx + 5, y, 3);
  y -= 6;
  text(T, `Scale 1:${s} at A3`, tx + 5, y, 2.5);
  y -= 5;
  text(T, `Issued ${o.issued}`, tx + 5, y, 2.5);
  y -= 5;
  text(T, "Units: millimetres", tx + 5, y, 2.5);
  y -= 6;
  e.line(T, p(tx, y), p(W - M, y));
  // The limit, boxed in red, on every sheet.
  y -= 8;
  const top = y + 5;
  for (const [i, l] of LIMIT.entries()) {
    text("A-SECT-MARK", l, tx + 5, y, i === 0 ? 2.6 : 2.2);
    y -= i === 0 ? 6 : 4.5;
  }
  e.rect("A-SECT-MARK", ...p(tx + 2, y + 1), ...p(W - M - 2, top));
  return { e, s, ox, oy, p, text };
}

/* -------------------------------------------------------------- helpers */

const mm = (v: number) => Math.round(v * 1000);

/** Solid wall pieces between openings, along the wall. */
export function wallSegments(w: DrawnWall): Array<[number, number]> {
  const segs: Array<[number, number]> = [];
  let cur = w.from;
  for (const op of [...w.openings].sort((a, b) => a.at - b.at)) {
    const a = op.at - op.width / 2;
    const b = op.at + op.width / 2;
    if (a > cur) segs.push([cur, a]);
    cur = Math.max(cur, b);
  }
  if (cur < w.to) segs.push([cur, w.to]);
  return segs;
}

function markFor(sched: ScheduleItem[], w: DrawnWall, op: DrawnOpening): string | undefined {
  const kind = openingKind(w, op);
  return sched.find(
    (q) =>
      q.kind === kind &&
      q.outside === w.exterior &&
      Math.abs(q.width - Math.round(op.width * 20) / 20) < 0.01 &&
      Math.abs(q.height - Math.round((op.top - Math.max(0, op.bottom)) * 20) / 20) < 0.01,
  )?.mark;
}

/** Rooms outside the walls by design (outside stair, verandah): drawn, but not floor area. */
export const isOutsideRoom = (r: { name: string }) => /^outside\b/i.test(r.name.trim());

/** The house footprint: walls and unit outlines. */
function bounds(m: Model, outlines: PlanRect[]) {
  return {
    minX: Math.min(-m.L / 2, ...outlines.map((r) => r.x0)),
    maxX: Math.max(m.L / 2, ...outlines.map((r) => r.x1)),
    minZ: Math.min(-m.W / 2, ...outlines.map((r) => r.z0)),
    maxZ: Math.max(m.W / 2, ...outlines.map((r) => r.z1)),
  };
}

/** Footprint plus anything drawn outside it (an outside stair), for placing the plan. */
function drawnBounds(m: Model, o: DrawingSetInput) {
  const b = bounds(m, o.outlines);
  const rs = o.rooms;
  return {
    minX: Math.min(b.minX, ...rs.map((r) => r.x0)),
    maxX: Math.max(b.maxX, ...rs.map((r) => r.x1)),
    minZ: Math.min(b.minZ, ...rs.map((r) => r.z0)),
    maxZ: Math.max(b.maxZ, ...rs.map((r) => r.z1)),
  };
}

/** Wall centre lines as grid lines, merging lines closer than 300 mm (back-to-back walls). */
export function gridLines(ats: number[]): number[] {
  const out: number[] = [];
  for (const v of [...ats].sort((a, b) => a - b))
    if (!out.length || v - out[out.length - 1] > 0.3) out.push(v);
  return out;
}

/** A chain of dimensions with 45° ticks; values in millimetres. */
function dimChain(sh: Sheet, pts: Pt[], horizontal: boolean, offset: number) {
  const { e, s } = sh;
  const L = "A-ANNO-DIMS";
  const tick = 1.2 * s;
  const th = 2.2 * s;
  const at = (q: Pt): Pt => (horizontal ? [q[0], q[1] + offset] : [q[0] + offset, q[1]]);
  const a = at(pts[0]);
  const b = at(pts[pts.length - 1]);
  e.line(L, a, b);
  for (const q of pts) {
    const d = at(q);
    e.line(L, q, d);
    e.line(L, [d[0] - tick, d[1] - tick], [d[0] + tick, d[1] + tick]);
  }
  for (let i = 1; i < pts.length; i++) {
    const p0 = at(pts[i - 1]);
    const p1 = at(pts[i]);
    const len = Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]));
    if (len < 1) continue;
    const mid: Pt = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
    if (horizontal) e.text(L, String(len), [mid[0], mid[1] + 0.8 * s], th, "center");
    else e.text(L, String(len), [mid[0] - 0.8 * s, mid[1]], th, "center", 90);
  }
}

function viewTitle(sh: Sheet, n: string, title: string, x: number, y: number) {
  const { e, p, s, text } = sh;
  e.circle("A-ANNO-NOTE", p(x + 4, y + 1.2), 4 * s);
  text("A-ANNO-NOTE", n, x + 4, y, 3.4, "center");
  text("A-ANNO-NOTE", title.toUpperCase(), x + 11, y + 0.6, 3.4);
  text("A-ANNO-NOTE", `Scale 1:${s}`, x + 11, y - 4.4, 2.4);
}

/* ---------------------------------------------------------------- blocks */

function defineBlocks(doc: DxfDocument) {
  // Door: leaf 1 unit long up the +y axis from the hinge, swinging to +x.
  doc.defineBlock("HAL-DOOR", (b) => {
    b.line("A-DOOR", [0, 0], [0, 1]);
    b.arc("A-DOOR", [0, 0], 1, 0, 90);
  });
  // Window: 1 unit along the wall (x), 1 unit through it (y, centred).
  doc.defineBlock("HAL-WINDOW", (b) => {
    for (const f of [-0.5, -0.12, 0.12, 0.5]) b.line("A-GLAZ", [0, f], [1, f]);
    b.line("A-GLAZ", [0, -0.5], [0, 0.5]);
    b.line("A-GLAZ", [1, -0.5], [1, 0.5]);
  });
  // North arrow, 1 unit tall.
  doc.defineBlock("HAL-NORTH", (b) => {
    b.circle("A-ANNO-NOTE", [0, 0], 0.5);
    b.polyline(
      "A-ANNO-NOTE",
      [
        [0, 0.5],
        [0.18, -0.35],
        [0, -0.18],
        [-0.18, -0.35],
      ],
      true,
    );
    b.text("A-ANNO-NOTE", "N", [0, 0.62], 0.3, "center");
  });
}

/* ------------------------------------------------------------ the sheets */

function sheetPlan(sh: Sheet, m: Model, o: DrawingSetInput) {
  const { e, s, p } = sh;
  const bb = bounds(m, o.outlines);
  const db = drawnBounds(m, o);
  const cx = AREA.x + AREA.w / 2;
  const cy = AREA.y + 12 + (AREA.h - 12) / 2;
  const midX = (db.minX + db.maxX) / 2;
  const midZ = (db.minZ + db.maxZ) / 2;
  // House-local metres (x east, z south) to model millimetres, north up.
  const P = (x: number, z: number): Pt => {
    const c = p(cx, cy);
    return [c[0] + mm(x - midX), c[1] - mm(z - midZ)];
  };
  const sched = openingSchedule(m.walls);
  const ground = (r: PlanRect) => r.level === 0;

  for (const w of m.walls) {
    const L = w.exterior ? "A-WALL-EXT" : "A-WALL-INT";
    const t = w.thick;
    for (const [a, b] of wallSegments(w)) {
      if (w.axis === "x") e.rect(L, ...P(a, w.at - t / 2), ...P(b, w.at + t / 2));
      else e.rect(L, ...P(w.at - t / 2, a), ...P(w.at + t / 2, b));
    }
    for (const op of w.openings) {
      const kind = openingKind(w, op);
      const a = op.at - op.width / 2;
      const b = op.at + op.width / 2;
      if (kind === "window") {
        if (w.axis === "x") e.insert("A-GLAZ", "HAL-WINDOW", P(a, w.at), mm(op.width), mm(t), 0);
        else e.insert("A-GLAZ", "HAL-WINDOW", P(w.at, a), mm(op.width), mm(t), -90);
      } else if (kind === "opening") {
        if (w.axis === "x") {
          e.line("A-OPNG", P(a, w.at - t / 2), P(b, w.at - t / 2));
          e.line("A-OPNG", P(a, w.at + t / 2), P(b, w.at + t / 2));
        } else {
          e.line("A-OPNG", P(w.at - t / 2, a), P(w.at - t / 2, b));
          e.line("A-OPNG", P(w.at + t / 2, a), P(w.at + t / 2, b));
        }
      } else {
        // Same swing rule as the PDF: outside doors open inwards, inside doors away from the centre line.
        const sign = w.exterior ? (w.at > 0 ? -1 : 1) : w.at >= 0 ? 1 : -1;
        const leaf = Math.min(op.width, 1.0);
        const k = mm(leaf);
        if (w.axis === "x") {
          const hz = w.at + (sign * t) / 2;
          e.insert("A-DOOR", "HAL-DOOR", P(a, hz), k, sign > 0 ? -k : k, 0);
          if (op.width > leaf + 0.05)
            e.line("A-DOOR", P(b, hz), P(b, hz + sign * (op.width - leaf)));
        } else {
          const hx = w.at + (sign * t) / 2;
          e.insert("A-DOOR", "HAL-DOOR", P(hx, a), k, sign > 0 ? k : -k, -90);
        }
      }
      const mark = markFor(sched, w, op);
      if (mark && (w.exterior || kind !== "opening")) {
        const off = (t / 2 + 0.45) * (w.exterior ? (w.at > 0 ? 1 : -1) : 1);
        const c = w.axis === "x" ? P(op.at, w.at + off) : P(w.at + off, op.at);
        if (kind === "window")
          e.rect("A-ANNO-TAGS", c[0] - 2.8 * s, c[1] - 1.8 * s, c[0] + 2.8 * s, c[1] + 1.8 * s);
        else e.circle("A-ANNO-TAGS", c, 2.2 * s);
        e.text("A-ANNO-TAGS", mark, [c[0], c[1] - 0.9 * s], 1.8 * s, "center");
      }
    }
  }

  // Rooms outside the walls (an outside stair): their outline, since no wall draws it.
  for (const r of o.rooms.filter((q) => ground(q) && isOutsideRoom(q)))
    e.rect("A-WALL-INT", ...P(r.x0, r.z0), ...P(r.x1, r.z1));
  for (const r of o.rooms.filter(ground)) {
    const c = P((r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    if (w < 1 || d < 1) continue;
    e.text("A-AREA-IDEN", r.name.toUpperCase(), [c[0], c[1] + 1.2 * s], 2.4 * s, "center");
    e.text("A-AREA-IDEN", `${(w * d).toFixed(1)} m2`, [c[0], c[1] - 2.2 * s], 2 * s, "center");
    e.text("A-AREA-IDEN", `${mm(w)} x ${mm(d)}`, [c[0], c[1] - 5.2 * s], 1.8 * s, "center");
  }

  for (const r of o.outlines.filter((q) => q.level > 0))
    e.rect("A-UPPR", ...P(r.x0, r.z0), ...P(r.x1, r.z1));

  // Grids on wall centre lines.
  const xs = gridLines(m.walls.filter((w) => w.axis === "z").map((w) => w.at));
  const zs = gridLines(m.walls.filter((w) => w.axis === "x").map((w) => w.at));
  const gTop = bb.minZ - 2.4;
  // Left-side annotation sits beyond anything drawn outside the walls.
  const spill = bb.minX - db.minX;
  const gLeft = db.minX - 2.4;
  xs.forEach((x, i) => {
    e.line("A-GRID", P(x, gTop + 0.4), P(x, bb.maxZ + 0.6));
    e.circle("A-GRID", P(x, gTop), 3.5 * s);
    e.text("A-GRID", String(i + 1), [P(x, gTop)[0], P(x, gTop)[1] - 1.2 * s], 3 * s, "center");
  });
  zs.forEach((z, i) => {
    e.line("A-GRID", P(gLeft + 0.4, z), P(bb.maxX + 0.6, z));
    e.circle("A-GRID", P(gLeft, z), 3.5 * s);
    e.text(
      "A-GRID",
      String.fromCharCode(65 + i),
      [P(gLeft, z)[0], P(gLeft, z)[1] - 1.2 * s],
      3 * s,
      "center",
    );
  });

  // Dimension chains: overall and wall-to-wall on the north side and the west side; front openings on the south.
  dimChain(sh, [P(bb.minX, bb.minZ), P(bb.maxX, bb.minZ)], true, mm(1.6));
  if (xs.length > 2) {
    const xb = [bb.minX, ...xs.slice(1, -1), bb.maxX];
    dimChain(
      sh,
      xb.map((x) => P(x, bb.minZ)),
      true,
      mm(1.0),
    );
  }
  dimChain(sh, [P(bb.minX, bb.maxZ), P(bb.minX, bb.minZ)], false, -mm(1.6 + spill));
  if (zs.length > 2) {
    const zb = [bb.maxZ, ...zs.slice(1, -1).reverse(), bb.minZ];
    dimChain(
      sh,
      zb.map((z) => P(bb.minX, z)),
      false,
      -mm(1.0 + spill),
    );
  }
  const front = m.walls.find((w) => w.exterior && w.axis === "x" && w.at > 0);
  if (front && front.openings.length) {
    const pts = [bb.minX];
    for (const op of [...front.openings].sort((a, b) => a.at - b.at))
      pts.push(op.at - op.width / 2, op.at + op.width / 2);
    pts.push(bb.maxX);
    dimChain(
      sh,
      pts.map((x) => P(x, bb.maxZ)),
      true,
      -mm(1.0),
    );
  }

  // Section marks, as on the PDF.
  const ax = sectionAX(o);
  const bz = sectionBZ(m, o);
  e.line("A-SECT-MARK", P(ax, bb.minZ - 2.7), P(ax, bb.maxZ + 1.5));
  e.line("A-SECT-MARK", P(db.minX - 0.6, bz), P(bb.maxX + 0.6, bz));
  for (const [q, l] of [
    // Clear of the grid bubbles (north) and the front dimension chain (south).
    [P(ax, bb.minZ - 3.0), "A"],
    [P(ax, bb.maxZ + 1.8), "A"],
    [P(db.minX - 0.9, bz), "B"],
    [P(bb.maxX + 0.9, bz), "B"],
  ] as Array<[Pt, string]>) {
    e.circle("A-SECT-MARK", q, 2.6 * s);
    e.text("A-SECT-MARK", l, [q[0], q[1] - 1 * s], 2.4 * s, "center");
  }

  e.insert(
    "A-ANNO-NOTE",
    "HAL-NORTH",
    p(AREA.x + AREA.w - 10, AREA.y + AREA.h - 14),
    14 * s,
    14 * s,
  );
  viewTitle(
    sh,
    "1",
    o.levels > 1 ? "Ground floor plan (upper level dashed)" : "Floor plan",
    AREA.x,
    AREA.y + 6,
  );
  const ext = m.walls.find((w) => w.exterior)?.thick ?? 0.2;
  const int = m.walls.find((w) => !w.exterior)?.thick ?? 0.1;
  sh.text(
    "A-ANNO-NOTE",
    `Plan cut at 1.2 m. Walls: outside ${mm(ext)} mm, inside ${mm(int)} mm. Room sizes are inside faces. D = door, W = window (see A-601).`,
    AREA.x + 70,
    AREA.y + 4,
    2.2,
  );
}

function sheetRoof(sh: Sheet, m: Model, o: DrawingSetInput) {
  const { e, p } = sh;
  const bb = bounds(m, o.outlines);
  const c = p(AREA.x + AREA.w / 2, AREA.y + 12 + (AREA.h - 12) / 2);
  const midX = (bb.minX + bb.maxX) / 2;
  const midZ = (bb.minZ + bb.maxZ) / 2;
  const P = (x: number, z: number): Pt => [c[0] + mm(x - midX), c[1] - mm(z - midZ)];
  const eave = m.roof.eaveM;
  const hl = m.L / 2 + eave;
  const hw = m.W / 2 + eave;
  if (m.masonry) {
    e.rect("A-WALL-HIDN", ...P(-m.L / 2, -m.W / 2), ...P(m.L / 2, m.W / 2));
    e.rect("A-ROOF", ...P(-hl, -hw), ...P(hl, hw));
    if (m.roof.form === "gable") e.line("A-ROOF", P(-hl, 0), P(hl, 0));
    else if (m.roof.form === "hip") {
      const rx = Math.max(0, hl - hw);
      e.line("A-ROOF", P(-rx, 0), P(rx, 0));
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) e.line("A-ROOF", P(sx * rx, 0), P(sx * hl, sz * hw));
    } else if (m.roof.form === "flat") {
      e.rect("A-ROOF", ...P(-m.L / 2 + 0.2, -m.W / 2 + 0.2), ...P(m.L / 2 - 0.2, m.W / 2 - 0.2));
      e.text(
        "A-ANNO-NOTE",
        "FLAT ROOF BEHIND PARAPET - FALLS TO OUTLETS",
        P(0, 0),
        2.4 * sh.s,
        "center",
      );
    } else {
      // Mono-pitch, high along the south (front): fall arrow to the north.
      e.line("A-ROOF", P(0, hw * 0.6), P(0, -hw * 0.6));
      e.line("A-ROOF", P(0, -hw * 0.6), P(-0.25, -hw * 0.6 + 0.4));
      e.line("A-ROOF", P(0, -hw * 0.6), P(0.25, -hw * 0.6 + 0.4));
      e.text("A-ANNO-NOTE", "FALL", P(0.4, 0), 2.4 * sh.s);
    }
  } else {
    const top = Math.max(...o.outlines.map((r) => r.level));
    for (const r of o.outlines)
      e.rect(r.level === top ? "A-ROOF" : "A-WALL-HIDN", ...P(r.x0, r.z0), ...P(r.x1, r.z1));
  }
  dimChain(sh, [P(-hl, -hw), P(hl, -hw)], true, mm(1.2));
  dimChain(sh, [P(-hl, hw), P(-hl, -hw)], false, -mm(1.2));
  e.insert(
    "A-ANNO-NOTE",
    "HAL-NORTH",
    p(AREA.x + AREA.w - 10, AREA.y + AREA.h - 14),
    14 * sh.s,
    14 * sh.s,
  );
  viewTitle(sh, "1", "Roof plan", AREA.x, AREA.y + 6);
  const form = m.masonry ? m.roof.form : "container roofs";
  sh.text(
    "A-ANNO-NOTE",
    m.masonry
      ? `Roof: ${form}, pitch ${Math.round(m.roof.pitchDeg)} deg, eaves ${mm(eave)} mm, cover ${m.cover}. Dashed: outside walls below.`
      : "Container roofs as supplied. Dashed: units below the top level.",
    AREA.x + 70,
    AREA.y + 4,
    2.2,
  );
}

function faceWalls(m: Model, face: Face): DrawnWall[] {
  return m.walls.filter(
    (w) =>
      w.exterior &&
      ((face === "south" && w.axis === "x" && w.at > 0) ||
        (face === "north" && w.axis === "x" && w.at < 0) ||
        (face === "east" && w.axis === "z" && w.at > 0) ||
        (face === "west" && w.axis === "z" && w.at < 0)),
  );
}

function elevation(sh: Sheet, m: Model, o: DrawingSetInput, face: Face, cx: number, baseY: number) {
  const { e, p } = sh;
  const base = p(cx, baseY);
  const E = (u: number, y: number): Pt => [base[0] + mm(u), base[1] + mm(y)];
  const long = face === "south" || face === "north";
  const half = (long ? m.L : m.W) / 2;
  const plinth = Math.max(0, m.plinth);
  e.line("A-GRND", E(-half - 2, 0), E(half + 2, 0));
  if (m.masonry) {
    e.rect("A-ELEV", ...E(-half, 0), ...E(half, plinth + m.H));
    if (plinth > 0) e.line("A-ELEV", E(-half, plinth), E(half, plinth));
  } else {
    for (const r of o.outlines) {
      const [u0, u1] = long
        ? [faceU(face, r.x0, 0), faceU(face, r.x1, 0)].sort((a, b) => a - b)
        : [faceU(face, 0, r.z0), faceU(face, 0, r.z1)].sort((a, b) => a - b);
      e.rect(
        "A-ELEV",
        ...E(u0, plinth + r.level * m.levelH),
        ...E(u1, plinth + (r.level + 1) * m.levelH),
      );
    }
  }
  const prof = roofProfile(m, face).map(([u, y]) => E(u, y + plinth));
  if (m.masonry) e.polyline("A-ROOF", prof, true);
  for (const w of faceWalls(m, face))
    for (const op of w.openings) {
      const [ua, ub] =
        w.axis === "x"
          ? [faceU(face, op.at - op.width / 2, 0), faceU(face, op.at + op.width / 2, 0)]
          : [faceU(face, 0, op.at - op.width / 2), faceU(face, 0, op.at + op.width / 2)];
      const y0 = plinth + m.floor + Math.max(0, op.bottom);
      const y1 = plinth + m.floor + op.top;
      e.rect("A-ELEV-OPNG", ...E(Math.min(ua, ub), y0), ...E(Math.max(ua, ub), y1));
      if (op.glass) e.line("A-ELEV-OPNG", E((ua + ub) / 2, y0), E((ua + ub) / 2, y1));
    }
  // Levels on the right.
  const top = Math.max(...prof.map((q) => q[1]));
  const lv: Array<[string, number]> = [
    ["+/-0.000 GROUND (ASSUMED)", 0],
    [`+${(plinth + m.floor).toFixed(3)} FFL`, plinth + m.floor],
    [
      `+${(plinth + (m.masonry ? m.H : m.levelH * o.levels)).toFixed(3)} WALL TOP`,
      plinth + (m.masonry ? m.H : m.levelH * o.levels),
    ],
  ];
  if (m.masonry)
    lv.push([`+${((top - base[1]) / 1000).toFixed(3)} ROOF TOP`, (top - base[1]) / 1000]);
  for (const [i, [label, y]] of lv.entries()) {
    const a = E(half + 0.6, y);
    e.line("A-ANNO-NOTE", E(half + 0.2, y), E(half + 2.4, y));
    // Ground reads below its line, the rest above, so close levels never overprint.
    const dy = i === 0 ? -2.6 * sh.s : 0.6 * sh.s;
    e.text("A-ANNO-NOTE", label, [a[0], a[1] + dy], 2 * sh.s);
  }
  dimChain(sh, [E(-half, 0), E(half, 0)], true, -mm(1.0));
}

function sheetElevations(sh: Sheet, m: Model, o: DrawingSetInput, faces: [Face, Face]) {
  const cx = AREA.x + AREA.w / 2 - 12;
  const rowH = (AREA.h - 20) / 2;
  faces.forEach((f, i) => {
    const baseY = AREA.y + 22 + (1 - i) * rowH;
    elevation(sh, m, o, f, cx, baseY);
    viewTitle(sh, String(i + 1), `${f} elevation`, AREA.x, baseY - 16);
  });
  sh.text(
    "A-ANNO-NOTE",
    "Ground taken as level at the plinth; the site's real fall needs a level survey. Openings as built in the 3D house.",
    AREA.x + 70,
    AREA.y + 4,
    2.2,
  );
}

/* ------------------------------------------------------------ quantities */

export type DrawingQuantities = {
  floorAreaM2: number;
  exteriorWallM: number;
  interiorWallM: number;
  wallHeightM: number;
  grossWallAreaM2: number;
  openingAreaM2: number;
  netWallAreaM2: number;
  doors: number;
  windows: number;
  archways: number;
};

/** Lengths, areas and counts measured from the drawing (not a bill of quantities). */
export function drawingQuantities(o: DrawingSetInput): DrawingQuantities {
  const m = model(o);
  const len = (ext: boolean) =>
    m.walls.filter((w) => w.exterior === ext).reduce((s, w) => s + Math.max(0, w.to - w.from), 0);
  const H = m.masonry ? m.H : m.levelH * Math.max(1, o.levels);
  const exteriorWallM = len(true);
  const interiorWallM = len(false);
  let openingAreaM2 = 0;
  let doors = 0;
  let windows = 0;
  let archways = 0;
  for (const w of m.walls)
    for (const op of w.openings) {
      openingAreaM2 += op.width * Math.max(0, op.top - Math.max(0, op.bottom));
      const k = openingKind(w, op);
      if (k === "door") doors++;
      else if (k === "window") windows++;
      else archways++;
    }
  const grossWallAreaM2 = (exteriorWallM + interiorWallM) * H;
  const floorAreaM2 = o.rooms
    .filter((r) => !isOutsideRoom(r))
    .reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  return {
    floorAreaM2: r1(floorAreaM2),
    exteriorWallM: r1(exteriorWallM),
    interiorWallM: r1(interiorWallM),
    wallHeightM: Math.round(H * 100) / 100,
    grossWallAreaM2: r1(grossWallAreaM2),
    openingAreaM2: r1(openingAreaM2),
    netWallAreaM2: r1(Math.max(0, grossWallAreaM2 - openingAreaM2)),
    doors,
    windows,
    archways,
  };
}

/* ---------------------------------------------------------------- checks */

export type DrawingCheck = { name: string; passed: boolean; detail: string };

/** Checks that the drawing agrees with itself. These are not building-code checks. */
export function drawingChecks(o: DrawingSetInput): DrawingCheck[] {
  const m = model(o);
  const out: DrawingCheck[] = [];
  let outside = 0;
  let overlap = 0;
  for (const w of m.walls) {
    const ops = [...w.openings].sort((a, b) => a.at - b.at);
    for (const [i, op] of ops.entries()) {
      if (op.at - op.width / 2 < w.from - 0.01 || op.at + op.width / 2 > w.to + 0.01) outside++;
      const nx = ops[i + 1];
      if (nx && op.at + op.width / 2 > nx.at - nx.width / 2 + 0.01) overlap++;
    }
  }
  const total = m.walls.reduce((n, w) => n + w.openings.length, 0);
  out.push({
    name: "Every door and window sits inside its wall",
    passed: outside === 0,
    detail:
      outside === 0 ? `${total} openings checked` : `${outside} of ${total} run past a wall end`,
  });
  out.push({
    name: "No two openings overlap in one wall",
    passed: overlap === 0,
    detail: overlap === 0 ? "No overlaps" : `${overlap} overlapping pairs`,
  });
  const bb = bounds(m, o.outlines);
  const inside = o.rooms.filter((r) => !isOutsideRoom(r));
  const outsideByDesign = o.rooms.length - inside.length;
  const loose = inside.filter(
    (r) =>
      r.x0 < bb.minX - 0.01 ||
      r.x1 > bb.maxX + 0.01 ||
      r.z0 < bb.minZ - 0.01 ||
      r.z1 > bb.maxZ + 0.01,
  ).length;
  out.push({
    name: "Every room lies inside the footprint",
    passed: loose === 0,
    detail:
      loose === 0
        ? `${inside.length} rooms checked${outsideByDesign ? `; ${outsideByDesign} outside by design (not floor area)` : ""}`
        : `${loose} rooms outside`,
  });
  const sched = openingSchedule(m.walls);
  const counted = sched.reduce((n, q) => n + q.count, 0);
  out.push({
    name: "Every opening is on the door and window schedule",
    passed: counted === total,
    detail: `${counted} scheduled of ${total}`,
  });
  return out;
}

const NOT_CHECKED = [
  "National Building Code 2024 beyond the indicative checks on A-602 (fire, access, sanitation, energy)",
  "County zoning, plot coverage, plot ratio and building lines (setbacks)",
  "Structure: foundations, beams, roof trusses (needs an engineer)",
  "Plumbing, drainage, septic or sewer, electrical and water supply",
  "The legal boundary, beacons and the site's levels (needs a licensed surveyor)",
];

/* ------------------------------------------------------- cover, schedules */

function sheetCover(sh: Sheet, o: DxfDrawingInput, checks: DrawingCheck[], code: CodeCheck[]) {
  const t = sh.text;
  let y = AREA.y + AREA.h - 8;
  t("A-ANNO-NOTE", "CONCEPT DRAWING SET (EDITABLE CAD)", AREA.x, y, 6);
  y -= 10;
  t("A-ANNO-NOTE", o.title, AREA.x, y, 4);
  y -= 7;
  if (o.place) {
    t("A-ANNO-NOTE", `Site point: ${o.place} (not a surveyed position)`, AREA.x, y, 2.8);
    y -= 6;
  }
  t(
    "A-ANNO-NOTE",
    `Issued ${o.issued}. Drawn at 1:1 in millimetres; each sheet is framed at its A3 print scale.`,
    AREA.x,
    y,
    2.8,
  );
  y -= 12;
  t("A-ANNO-NOTE", "SHEETS", AREA.x, y, 3.4);
  y -= 6;
  for (const q of sheetList(o)) {
    t("A-ANNO-NOTE", `${q.no}   ${q.title}`, AREA.x + 4, y, 2.6);
    y -= 4.6;
  }
  y -= 6;
  t("A-ANNO-NOTE", "CHECKED: THE DRAWING AGREES WITH ITSELF", AREA.x, y, 3.4);
  y -= 6;
  for (const c of checks) {
    t("A-ANNO-NOTE", `[${c.passed ? "PASS" : "FAIL"}] ${c.name} - ${c.detail}`, AREA.x + 4, y, 2.6);
    y -= 4.6;
  }
  y -= 6;
  const tally = codeTally(code);
  t("A-ANNO-NOTE", "INDICATIVE NATIONAL BUILDING CODE 2024 CHECKS (SEE A-602)", AREA.x, y, 3.4);
  y -= 6;
  t(
    "A-ANNO-NOTE",
    `${tally.meets} meet, ${tally.below} below, ${tally.notAssessed} not assessed. Indicative only: a registered architect confirms compliance.`,
    AREA.x + 4,
    y,
    2.6,
  );
  y -= 10;
  t("A-SECT-MARK", "NOT CHECKED (NEEDS PROFESSIONALS AND THE COUNTY)", AREA.x, y, 3.4);
  y -= 6;
  for (const n of NOT_CHECKED) {
    t("A-ANNO-NOTE", `- ${n}`, AREA.x + 4, y, 2.6);
    y -= 4.6;
  }
  // Layer guide on the right of the drawable area.
  let ly = AREA.y + AREA.h - 8;
  const lx = AREA.x + 178;
  t("A-ANNO-NOTE", "LAYERS", lx, ly, 3.4);
  ly -= 6;
  for (const l of LAYERS) {
    t("A-ANNO-NOTE", l.name, lx, ly, 2.2);
    t("A-ANNO-NOTE", l.desc, lx + 24, ly, 2.2);
    ly -= 4;
  }
  ly -= 4;
  t("A-ANNO-NOTE", "BLOCKS: HAL-DOOR (leaf + swing), HAL-WINDOW, HAL-NORTH", lx, ly, 2.2);
}

function table(
  sh: Sheet,
  x: number,
  y: number,
  cols: number[],
  rows: string[][],
  size = 2.4,
): number {
  const rowH = size * 2.2;
  const w = cols.reduce((s, c) => s + c, 0);
  let yy = y;
  for (const [ri, r] of rows.entries()) {
    sh.e.line("A-SCHD", sh.p(x, yy), sh.p(x + w, yy));
    let xx = x;
    r.forEach((cell, ci) => {
      sh.text("A-SCHD", cell, xx + 1.5, yy - rowH + 1.4, ri === 0 ? size * 0.95 : size);
      xx += cols[ci];
    });
    yy -= rowH;
  }
  sh.e.line("A-SCHD", sh.p(x, yy), sh.p(x + w, yy));
  let xx = x;
  for (const c of [0, ...cols]) {
    xx += c;
    sh.e.line("A-SCHD", sh.p(xx, y), sh.p(xx, yy));
  }
  return yy;
}

function sheetSchedules(sh: Sheet, m: Model, o: DrawingSetInput) {
  const sched = openingSchedule(m.walls);
  let y = AREA.y + AREA.h - 6;
  sh.text("A-ANNO-NOTE", "DOOR AND WINDOW SCHEDULE", AREA.x, y, 3.4);
  y -= 3;
  y = table(
    sh,
    AREA.x,
    y,
    [16, 26, 22, 22, 18, 14, 28],
    [
      ["MARK", "TYPE", "WIDTH mm", "HEIGHT mm", "SILL mm", "NO.", "WALL"],
      ...sched.map((q) => [
        q.mark,
        q.kind === "opening" ? "archway" : q.kind,
        String(mm(q.width)),
        String(mm(q.height)),
        q.kind === "window" ? String(mm(q.sill)) : "-",
        String(q.count),
        q.outside ? "outside" : "inside",
      ]),
    ],
  );
  y -= 10;
  sh.text("A-ANNO-NOTE", "ROOM SCHEDULE (INSIDE FACES)", AREA.x, y, 3.4);
  y -= 3;
  y = table(
    sh,
    AREA.x,
    y,
    [52, 14, 40, 24],
    [
      ["ROOM", "LEVEL", "SIZE mm", "AREA m2"],
      ...o.rooms.map((r) => [
        r.name,
        String(r.level),
        `${mm(r.x1 - r.x0)} x ${mm(r.z1 - r.z0)}`,
        ((r.x1 - r.x0) * (r.z1 - r.z0)).toFixed(1),
      ]),
    ],
  );
  const q = drawingQuantities(o);
  let qy = AREA.y + AREA.h - 6;
  const qx = AREA.x + 160;
  sh.text("A-ANNO-NOTE", "QUANTITIES MEASURED FROM THE DRAWING", qx, qy, 3.4);
  qy -= 3;
  qy = table(
    sh,
    qx,
    qy,
    [80, 32],
    [
      ["ITEM", "VALUE"],
      ["Floor area (inside faces)", `${q.floorAreaM2} m2`],
      ["Outside walls (length)", `${q.exteriorWallM} m`],
      ["Inside walls (length)", `${q.interiorWallM} m`],
      ["Wall height used", `${q.wallHeightM} m`],
      ["Wall area, gross", `${q.grossWallAreaM2} m2`],
      ["Openings area", `${q.openingAreaM2} m2`],
      ["Wall area, net of openings", `${q.netWallAreaM2} m2`],
      ["Doors / windows / archways", `${q.doors} / ${q.windows} / ${q.archways}`],
    ],
  );
  qy -= 6;
  for (const l of [
    "Lengths are along wall centre lines; areas exclude plinth, parapet and gables.",
    "Not a bill of quantities and not a price. A quantity surveyor prices the final design;",
    "HALISIA's Build cost calculator gives an indicative cost from current prices.",
  ]) {
    sh.text("A-ANNO-NOTE", l, qx, qy, 2.2);
    qy -= 4.2;
  }
}

/* ------------------------------------------------------------- sections */

const FOOTING_NOTE: Record<"strip" | "columns", string> = {
  strip: `Strip footing (typical): C15 (1:3:6) concrete, ${mm(TYPICAL.footingW)} x ${mm(TYPICAL.footingT)} mm under outside walls, ${mm(TYPICAL.footingInnerW)} mm wide under inside walls, bottom at least ${TYPICAL.footingDepth.toFixed(1)} m below ground on firm soil. Engineer to design.`,
  columns:
    "Columns 300 x 300 mm on 1000 x 1000 x 350 mm pad footings, tied by 250 x 400 mm ground beams that carry the walls and a suspended slab. Engineer to design.",
};

function wrap(t: string, n = 110): string[] {
  const out: string[] = [];
  let cur = "";
  for (const w of t.split(/\s+/)) {
    if ((cur + " " + w).trim().length > n && cur) {
      out.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  return out;
}

function section(
  sh: Sheet,
  m: Model,
  o: DrawingSetInput,
  which: "A" | "B",
  cx: number,
  baseY: number,
) {
  const { e, s } = sh;
  const across = which === "A";
  const at = across ? sectionAX(o) : sectionBZ(m, o);
  const half = (across ? m.W : m.L) / 2;
  const plinth = Math.max(0, m.plinth);
  const base = sh.p(cx, baseY);
  // A-A looks west (u = -z, south on the left); B-B looks north (u = x).
  const uOf = (v: number) => (across ? -v : v);
  const E = (u: number, y: number): Pt => [base[0] + mm(u), base[1] + mm(y)];
  const rect = (layer: string, u0: number, y0: number, u1: number, y1: number) =>
    e.rect(
      layer,
      ...E(Math.min(u0, u1), Math.min(y0, y1)),
      ...E(Math.max(u0, u1), Math.max(y0, y1)),
    );
  e.line("A-GRND", E(-half - 1.4, 0), E(half + 1.4, 0));
  const fd = TYPICAL.footingDepth;
  const columns = o.foundation.kind === "columns_beams";
  if (m.masonry) {
    for (const { w, op } of cutWalls(m, across ? "x" : "z", at)) {
      const u = uOf(w.at);
      const fw = columns ? 1.0 : w.exterior ? TYPICAL.footingW : TYPICAL.footingInnerW;
      const ft = columns ? 0.35 : TYPICAL.footingT;
      rect("A-FNDN", u - fw / 2, -fd, u + fw / 2, -fd + ft);
      rect("A-FNDN", u - w.thick / 2, -fd + ft, u + w.thick / 2, plinth);
      const L = w.exterior ? "A-WALL-EXT" : "A-WALL-INT";
      const top = plinth + m.H;
      if (!op) rect(L, u - w.thick / 2, plinth, u + w.thick / 2, top);
      else {
        const b = plinth + m.floor + Math.max(0, op.bottom);
        const h = plinth + m.floor + op.top;
        if (b > plinth + 0.02) rect(L, u - w.thick / 2, plinth, u + w.thick / 2, b);
        if (h < top - 0.02) rect(L, u - w.thick / 2, h, u + w.thick / 2, top);
        if (op.glass) e.line("A-GLAZ", E(u, b), E(u, h));
      }
    }
    const inner = half - (m.walls.find((w) => w.exterior)?.thick ?? 0.2);
    rect("A-SECT-FILL", -inner, plinth - TYPICAL.slab, inner, plinth);
    rect(
      "A-SECT-FILL",
      -inner,
      plinth - TYPICAL.slab - TYPICAL.hardcore - TYPICAL.blinding,
      inner,
      plinth - TYPICAL.slab,
    );
    const face: Face = across ? "east" : "south";
    e.polyline(
      "A-ROOF",
      roofProfile(m, face).map(([u, y]) => E(u, y + plinth)),
      true,
    );
    e.line("A-SECT-FILL", E(-inner, plinth + m.H), E(inner, plinth + m.H));
  } else {
    const hit = o.outlines.filter((r) =>
      across ? at >= r.x0 - 1e-6 && at <= r.x1 + 1e-6 : at >= r.z0 - 1e-6 && at <= r.z1 + 1e-6,
    );
    for (const r of hit) {
      const [a, b] = across ? [uOf(r.z1), uOf(r.z0)] : [r.x0, r.x1];
      rect("A-WALL-EXT", a, plinth + r.level * m.levelH, b, plinth + (r.level + 1) * m.levelH);
    }
    for (const u of [-half + 0.2, half - 0.2]) {
      rect("A-FNDN", u - 0.45, -0.6, u + 0.45, -0.3);
      rect("A-FNDN", u - 0.25, -0.3, u + 0.25, plinth);
    }
  }
  const lv: Array<[string, number]> = [
    ["+/-0.000 GROUND (ASSUMED)", 0],
    [`+${(plinth + m.floor).toFixed(3)} FFL`, plinth + m.floor],
    [
      `+${(plinth + (m.masonry ? m.H : m.levelH * o.levels)).toFixed(3)} WALL TOP`,
      plinth + (m.masonry ? m.H : m.levelH * o.levels),
    ],
  ];
  if (!columns && m.masonry) lv.push([`-${fd.toFixed(3)} FOOTING BOTTOM`, -fd]);
  for (const [i, [label, y]] of lv.entries()) {
    const a = E(half + 0.8, y);
    e.line("A-ANNO-NOTE", E(half + 0.4, y), E(half + 2.6, y));
    e.text("A-ANNO-NOTE", label, [a[0], a[1] + (i === 0 ? -2.6 * s : 0.6 * s)], 2 * s);
  }
  dimChain(sh, [E(-half, -fd - 0.3), E(half, -fd - 0.3)], true, -mm(0.6));
}

function sheetSections(sh: Sheet, m: Model, o: DrawingSetInput) {
  const cx = AREA.x + AREA.w / 2 - 14;
  const rowH = (AREA.h - 30) / 2;
  (["A", "B"] as const).forEach((w, i) => {
    const baseY = AREA.y + 40 + (1 - i) * rowH;
    section(sh, m, o, w, cx, baseY);
    viewTitle(sh, String(i + 1), `Section ${w}-${w}`, AREA.x, baseY - 30);
  });
  const note = m.masonry
    ? o.foundation.kind === "columns_beams"
      ? FOOTING_NOTE.columns
      : FOOTING_NOTE.strip
    : "Container pads (typical): 900 x 900 x 300 mm concrete pads under the unit corner castings. Engineer to design.";
  let y = AREA.y + 8;
  for (const l of wrap(
    `${note} Section marks on A-101. Ground shown level; the real fall needs a level survey.`,
  )) {
    sh.text("A-ANNO-NOTE", l, AREA.x + 70, y, 2.2);
    y -= 3.8;
  }
}

/* ----------------------------------------------------------- foundation */

function sheetFoundation(sh: Sheet, m: Model, o: DrawingSetInput) {
  const { e, p } = sh;
  const bb = bounds(m, o.outlines);
  const db = drawnBounds(m, o);
  const c = p(AREA.x + AREA.w / 2, AREA.y + 50 + (AREA.h - 50) / 2);
  const midX = (db.minX + db.maxX) / 2;
  const midZ = (db.minZ + db.maxZ) / 2;
  const P = (x: number, z: number): Pt => [c[0] + mm(x - midX), c[1] - mm(z - midZ)];
  const columns = o.foundation.kind === "columns_beams";
  if (m.masonry) {
    for (const w of m.walls) {
      const fw = w.exterior ? TYPICAL.footingW : TYPICAL.footingInnerW;
      const t = w.thick;
      if (w.axis === "x") {
        e.rect("A-WALL-HIDN", ...P(w.from, w.at - t / 2), ...P(w.to, w.at + t / 2));
        if (!columns)
          e.rect(
            "A-FNDN",
            ...P(w.from - (w.exterior ? fw / 2 : 0), w.at - fw / 2),
            ...P(w.to + (w.exterior ? fw / 2 : 0), w.at + fw / 2),
          );
      } else {
        e.rect("A-WALL-HIDN", ...P(w.at - t / 2, w.from), ...P(w.at + t / 2, w.to));
        if (!columns) e.rect("A-FNDN", ...P(w.at - fw / 2, w.from), ...P(w.at + fw / 2, w.to));
      }
    }
    if (columns) {
      const xs = gridLines(m.walls.filter((w) => w.axis === "z" && w.exterior).map((w) => w.at));
      const zs = gridLines(m.walls.filter((w) => w.axis === "x" && w.exterior).map((w) => w.at));
      for (const x of xs)
        for (const z of zs) e.rect("A-FNDN", ...P(x - 0.5, z - 0.5), ...P(x + 0.5, z + 0.5));
    }
  } else {
    for (const r of o.outlines.filter((q) => q.level === 0)) {
      e.rect("A-WALL-HIDN", ...P(r.x0, r.z0), ...P(r.x1, r.z1));
      const n = Math.max(2, Math.round((r.x1 - r.x0) / 3) + 1);
      for (let i = 0; i < n; i++) {
        const x = r.x0 + 0.3 + ((r.x1 - r.x0 - 0.6) * i) / (n - 1);
        for (const z of [r.z0 + 0.3, r.z1 - 0.3])
          e.rect("A-FNDN", ...P(x - 0.45, z - 0.45), ...P(x + 0.45, z + 0.45));
      }
    }
  }
  dimChain(sh, [P(bb.minX, bb.minZ), P(bb.maxX, bb.minZ)], true, mm(1.4));
  dimChain(sh, [P(bb.minX, bb.maxZ), P(bb.minX, bb.minZ)], false, -mm(1.4 + bb.minX - db.minX));
  e.insert(
    "A-ANNO-NOTE",
    "HAL-NORTH",
    p(AREA.x + AREA.w - 10, AREA.y + AREA.h - 14),
    14 * sh.s,
    14 * sh.s,
  );
  viewTitle(sh, "1", "Foundation plan", AREA.x, AREA.y + 6);
  const f = o.foundation;
  let y = AREA.y + 44;
  for (const l of [
    `Suggested foundation: ${f.name}. ${f.summary} ${f.why}`,
    m.masonry
      ? columns
        ? FOOTING_NOTE.columns
        : FOOTING_NOTE.strip
      : "Container pads (typical): 900 x 900 x 300 mm concrete under the corner castings and along the long sides. Engineer to design.",
    ...f.checks.map((q) => `Check: ${q}`),
  ])
    for (const w of wrap(l, 120)) {
      if (y < AREA.y + 15) break;
      sh.text("A-ANNO-NOTE", w, AREA.x + 4, y, 2.1);
      y -= 3.6;
    }
}

/* --------------------------------------------------------- code checks */

export type CodeCheckStatus = "meets" | "below" | "not assessed";

export type CodeCheck = {
  /** Paragraph of the National Building Code 2024 (Legal Notice 47 of 2024). */
  para: string;
  rule: string;
  item: string;
  required: string;
  found: string;
  status: CodeCheckStatus;
};

const HABITABLE = /bed|living|lounge|dining|study|family|sitting|master/i;
const NOT_HABITABLE =
  /bath|wc|toilet|shower|store|dressing|corridor|hall|passage|stair|garage|laundry|pantry|outside/i;
const WET = /bath|wc|toilet|shower/i;
const STAIR = /stair/i;

export const isHabitable = (name: string) => HABITABLE.test(name) && !NOT_HABITABLE.test(name);

/** Windows (glass openings) whose centre lies on the side of the wall facing this room. */
function roomWindows(m: Model, r: PlanRect): DrawnOpening[] {
  const out: DrawnOpening[] = [];
  const inside = (x: number, z: number) =>
    x >= r.x0 - 0.02 && x <= r.x1 + 0.02 && z >= r.z0 - 0.02 && z <= r.z1 + 0.02;
  for (const w of m.walls)
    for (const op of w.openings) {
      if (!op.glass) continue;
      const d = w.thick / 2 + 0.06;
      const pts: Pt[] =
        w.axis === "x"
          ? [
              [op.at, w.at - d],
              [op.at, w.at + d],
            ]
          : [
              [w.at - d, op.at],
              [w.at + d, op.at],
            ];
      if (pts.some(([x, z]) => inside(x, z))) out.push(op);
    }
  return out;
}

const f2 = (v: number) => v.toFixed(2);

/**
 * Indicative checks against numeric rules of the National Building Code 2024
 * (Legal Notice No. 47 of 2024). They read the concept drawing only, so a
 * "meets" here is not compliance: a registered architect confirms that.
 */
export function codeChecks(o: DrawingSetInput): CodeCheck[] {
  const m = model(o);
  const out: CodeCheck[] = [];
  const push = (c: Omit<CodeCheck, "status"> & { ok: boolean | null }) =>
    out.push({ ...c, status: c.ok === null ? "not assessed" : c.ok ? "meets" : "below" });
  const clear = m.masonry ? m.H - m.floor : null;
  for (const r of o.rooms) {
    const w = r.x1 - r.x0;
    const d = r.z1 - r.z0;
    const area = w * d;
    const minDim = Math.min(w, d);
    if (isHabitable(r.name)) {
      push({
        para: "87(2)",
        rule: "Habitable room area",
        item: r.name,
        required: ">= 7.0 m2",
        found: `${area.toFixed(1)} m2`,
        ok: area >= 7.0,
      });
      push({
        para: "87(2)",
        rule: "Habitable room internal dimension",
        item: r.name,
        required: ">= 2.10 m",
        found: `${f2(minDim)} m`,
        ok: minDim >= 2.1,
      });
      push({
        para: "93(1)",
        rule: "Habitable room height, floor to ceiling",
        item: r.name,
        required: ">= 2.40 m",
        found: clear === null ? "unit height not modelled" : `${f2(clear)} m (to wall plate)`,
        ok: clear === null ? null : clear >= 2.4,
      });
      const win = m.masonry
        ? roomWindows(m, r).reduce(
            (s, q) => s + q.width * Math.max(0, q.top - Math.max(0, q.bottom)),
            0,
          )
        : null;
      push({
        para: "143(1)",
        rule: "Window area for daylight",
        item: r.name,
        required: `>= ${(area / 10).toFixed(2)} m2 (1/10 of floor)`,
        found: win === null ? "openings not modelled" : `${win.toFixed(2)} m2`,
        ok: win === null ? null : win >= area / 10 - 1e-6,
      });
    }
    if (WET.test(r.name)) {
      push({
        para: "300(1)",
        rule: "Bathroom area and width",
        item: r.name,
        required: ">= 2.5 m2, >= 0.90 m",
        found: `${area.toFixed(1)} m2, ${f2(minDim)} m`,
        ok: area >= 2.5 && minDim >= 0.9,
      });
      const win = m.masonry
        ? roomWindows(m, r).reduce(
            (s, q) => s + q.width * Math.max(0, q.top - Math.max(0, q.bottom)),
            0,
          )
        : null;
      push({
        para: "301(1)",
        rule: "Opening for lighting and ventilation",
        item: r.name,
        required: `>= ${(area * 0.1).toFixed(2)} m2 (10% of floor)`,
        found: win === null ? "openings not modelled" : `${win.toFixed(2)} m2`,
        ok: win === null ? null : win >= area * 0.1 - 1e-6,
      });
    }
    if (STAIR.test(r.name))
      push({
        para: "203(1)",
        rule: "Staircase clear width",
        item: r.name,
        required: ">= 0.90 m",
        found: `${f2(minDim)} m (stair zone)`,
        ok: minDim >= 0.9,
      });
  }
  if (m.masonry) {
    const sched = openingSchedule(m.walls).filter((q) => q.kind === "window");
    for (const q of sched) {
      const head = q.sill + q.height - m.floor;
      push({
        para: "165(2)(b)",
        rule: "Top of window above floor",
        item: `Window ${q.mark}`,
        required: ">= 2.10 m",
        found: `${f2(head)} m above finished floor`,
        ok: head >= 2.1 - 1e-6,
      });
    }
  }
  return out;
}

export function codeTally(c: CodeCheck[]) {
  return {
    meets: c.filter((q) => q.status === "meets").length,
    below: c.filter((q) => q.status === "below").length,
    notAssessed: c.filter((q) => q.status === "not assessed").length,
  };
}

function sheetCode(sh: Sheet, code: CodeCheck[]) {
  let y = AREA.y + AREA.h - 6;
  sh.text(
    "A-ANNO-NOTE",
    "INDICATIVE CHECKS: NATIONAL BUILDING CODE 2024 (LEGAL NOTICE NO. 47 OF 2024)",
    AREA.x,
    y,
    3.2,
  );
  y -= 5;
  for (const l of [
    "Read from this concept drawing only. 'Meets' is not compliance; 'below' flags something to fix in design.",
    "A registered architect checks the full Code and the county approves the plans. Heights are to the wall plate; a ceiling lowers them.",
  ]) {
    sh.text("A-ANNO-NOTE", l, AREA.x, y, 2.2);
    y -= 4;
  }
  y -= 2;
  y = table(
    sh,
    AREA.x,
    y,
    [16, 62, 44, 50, 52, 26],
    [
      ["PARA", "RULE", "ROOM / ITEM", "REQUIRED", "FOUND", "RESULT"],
      ...code.map((q) => [q.para, q.rule, q.item, q.required, q.found, q.status.toUpperCase()]),
    ],
    2.1,
  );
  const t = codeTally(code);
  sh.text(
    "A-ANNO-NOTE",
    `${t.meets} meet, ${t.below} below, ${t.notAssessed} not assessed.`,
    AREA.x,
    y - 5,
    2.6,
  );
}

/* ------------------------------------------------------------------ main */

/** Build the editable drawing set as DXF text (AutoCAD R12, millimetres). */
/* ------------------------------------------------------------ site plan */

type XZ = { x: number; z: number };

/** Same rotation sense as Plot Planner's placements. */
function turn(q: XZ, deg: number): XZ {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  return { x: q.x * c - q.z * sn, z: q.x * sn + q.z * c };
}

/** The footprint pieces drawn on the site plan, house-local metres. */
function siteFootprint(m: Model, o: DrawingSetInput): PlanRect[] {
  const ground = o.outlines.filter((r) => r.level === 0);
  const base: PlanRect[] = ground.length
    ? ground
    : [{ x0: -m.L / 2, x1: m.L / 2, z0: -m.W / 2, z1: m.W / 2, level: 0 }];
  const outside = o.rooms.filter((r) => r.level === 0 && isOutsideRoom(r.name));
  return [...base, ...outside];
}

export type SiteGaps = {
  /** Smallest gap from the house to each plot edge, metres (negative: crosses it). */
  front: number;
  back: number;
  left: number;
  right: number;
  inside: boolean;
  /** Footprint area over plot area, per cent (outside stairs excluded). */
  coveragePct: number;
  plotAreaM2: number;
};

type EdgeName = "front" | "back" | "left" | "right";

/** Plot-local corner of the house nearest each edge, and the gap there. */
function nearestToEdges(m: Model, o: DrawingSetInput, plot: PlotOnSite) {
  const hw = plot.widthM / 2;
  const hd = plot.depthM / 2;
  const corners: XZ[] = [];
  for (const r of siteFootprint(m, o))
    for (const [x, z] of [
      [r.x0, r.z0],
      [r.x1, r.z0],
      [r.x1, r.z1],
      [r.x0, r.z1],
    ]) {
      const w = turn({ x, z }, plot.houseRotationDeg);
      corners.push(turn({ x: w.x + plot.houseX, z: w.z + plot.houseZ }, -plot.rotationDeg));
    }
  const gapOf: Record<EdgeName, (q: XZ) => number> = {
    front: (q) => q.z + hd,
    back: (q) => hd - q.z,
    left: (q) => q.x + hw,
    right: (q) => hw - q.x,
  };
  const out = {} as Record<EdgeName, { gap: number; at: XZ }>;
  for (const k of Object.keys(gapOf) as EdgeName[]) {
    let best = corners[0];
    for (const q of corners) if (gapOf[k](q) < gapOf[k](best)) best = q;
    out[k] = { gap: gapOf[k](best), at: best };
  }
  return out;
}

/** Gaps between the drawn house and the plot edges, for the site plan sheet. */
export function siteGaps(o: DxfDrawingInput): SiteGaps | null {
  const plot = o.plot;
  if (!plot) return null;
  const m = model(o);
  const n = nearestToEdges(m, o, plot);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const foot = siteFootprint(m, o)
    .filter((r) => !("name" in r))
    .reduce((a, r) => a + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
  const plotAreaM2 = plot.widthM * plot.depthM;
  const g = {
    front: r1(n.front.gap),
    back: r1(n.back.gap),
    left: r1(n.left.gap),
    right: r1(n.right.gap),
  };
  return {
    ...g,
    inside: Math.min(g.front, g.back, g.left, g.right) >= 0,
    coveragePct: Math.round((foot / plotAreaM2) * 1000) / 10,
    plotAreaM2: Math.round(plotAreaM2 * 10) / 10,
  };
}

/** Paper size of the site plan view, metres, for choosing its scale. */
function siteSpan(m: Model, o: DrawingSetInput, plot: PlotOnSite) {
  const pts: XZ[] = [];
  const hw = plot.widthM / 2;
  const hd = plot.depthM / 2;
  for (const [x, z] of [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ])
    pts.push(turn({ x, z }, plot.rotationDeg));
  for (const r of siteFootprint(m, o))
    for (const [x, z] of [
      [r.x0, r.z0],
      [r.x1, r.z1],
      [r.x0, r.z1],
      [r.x1, r.z0],
    ]) {
      const w = turn({ x, z }, plot.houseRotationDeg);
      pts.push({ x: w.x + plot.houseX, z: w.z + plot.houseZ });
    }
  const xs = pts.map((q) => q.x);
  const zs = pts.map((q) => q.z);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
  };
}

const SITE_NOTES = [
  "The plot outline is drawn from the size chosen in Plot Planner around the selected map point,",
  "not from a survey or the land registry. No legal boundary, beacon or title is shown.",
  "Gaps are measured on this drawing from the nearest corner of the house to each plot edge.",
  "Check the county's building lines (setbacks), plot coverage and plot ratio before relying on them.",
];

function sheetSite(sh: Sheet, m: Model, o: DxfDrawingInput) {
  const plot = o.plot;
  if (!plot) return;
  const { e, s, p, text } = sh;
  const span = siteSpan(m, o, plot);
  const notesH = 38;
  const cx = AREA.x + AREA.w / 2;
  const cy = AREA.y + notesH + (AREA.h - notesH) / 2;
  const midX = (span.minX + span.maxX) / 2;
  const midZ = (span.minZ + span.maxZ) / 2;
  // Plot-centred world metres (x east, z south) to model millimetres, north up.
  const P = (q: XZ): Pt => {
    const c = p(cx, cy);
    return [c[0] + mm(q.x - midX), c[1] - mm(q.z - midZ)];
  };
  const fromPlot = (q: XZ) => P(turn(q, plot.rotationDeg));
  const fromHouse = (x: number, z: number) => {
    const w = turn({ x, z }, plot.houseRotationDeg);
    return P({ x: w.x + plot.houseX, z: w.z + plot.houseZ });
  };
  const hw = plot.widthM / 2;
  const hd = plot.depthM / 2;
  // Plot outline, and the road side (front) marked outside it.
  const pc: XZ[] = [
    { x: -hw, z: -hd },
    { x: hw, z: -hd },
    { x: hw, z: hd },
    { x: -hw, z: hd },
  ];
  e.polyline("C-PLOT", pc.map(fromPlot), true);
  const road = 1.2;
  e.line("C-PLOT", fromPlot({ x: -hw, z: -hd - road }), fromPlot({ x: hw, z: -hd - road }));
  const ra = fromPlot({ x: -hw, z: -hd });
  const rb = fromPlot({ x: hw, z: -hd });
  const ang = (Math.atan2(rb[1] - ra[1], rb[0] - ra[0]) * 180) / Math.PI;
  const upright = ang > 90 || ang < -90 ? ang + 180 : ang;
  e.text(
    "A-ANNO-NOTE",
    "ROAD SIDE (FRONT, AS SET IN PLOT PLANNER)",
    fromPlot({ x: 0, z: -hd - road - 1.2 }),
    2.4 * s,
    "center",
    Math.round(upright * 10) / 10,
  );
  const wl = fromPlot({ x: 0, z: hd + 1.2 });
  e.text(
    "A-ANNO-NOTE",
    `PLOT ${plot.widthM.toFixed(1)} x ${plot.depthM.toFixed(1)} m (CHOSEN, NOT SURVEYED)`,
    wl,
    2.4 * s,
    "center",
  );

  // The house footprint.
  for (const r of siteFootprint(m, o)) {
    const layer = "name" in r ? "A-WALL-INT" : "A-WALL-EXT";
    e.polyline(
      layer,
      [fromHouse(r.x0, r.z0), fromHouse(r.x1, r.z0), fromHouse(r.x1, r.z1), fromHouse(r.x0, r.z1)],
      true,
    );
  }
  const hc = fromHouse(0, 0);
  e.text("A-AREA-IDEN", "HOUSE", [hc[0], hc[1] + 1.2 * s], 3 * s, "center");
  e.text(
    "A-AREA-IDEN",
    `${m.L.toFixed(1)} x ${m.W.toFixed(1)} m`,
    [hc[0], hc[1] - 3 * s],
    2.2 * s,
    "center",
  );

  // Gap from the nearest corner to each edge, square to that edge.
  const n = nearestToEdges(m, o, plot);
  const foot: Record<EdgeName, (q: XZ) => XZ> = {
    front: (q) => ({ x: q.x, z: -hd }),
    back: (q) => ({ x: q.x, z: hd }),
    left: (q) => ({ x: -hw, z: q.z }),
    right: (q) => ({ x: hw, z: q.z }),
  };
  const tick = 1.2 * s;
  for (const k of Object.keys(foot) as EdgeName[]) {
    const a = fromPlot(n[k].at);
    const b = fromPlot(foot[k](n[k].at));
    e.line("A-ANNO-DIMS", a, b);
    for (const q of [a, b])
      e.line("A-ANNO-DIMS", [q[0] - tick, q[1] - tick], [q[0] + tick, q[1] + tick]);
    const mid: Pt = [(a[0] + b[0]) / 2 + 1.5 * s, (a[1] + b[1]) / 2 + 1.5 * s];
    e.text("A-ANNO-DIMS", `${k.toUpperCase()} ${n[k].gap.toFixed(1)} m`, mid, 2.2 * s, "left");
  }

  e.insert(
    "A-ANNO-NOTE",
    "HAL-NORTH",
    p(AREA.x + AREA.w - 10, AREA.y + AREA.h - 14),
    14 * s,
    14 * s,
  );
  viewTitle(sh, "1", "Site plan", AREA.x + 2, AREA.y + notesH - 6);

  const g = siteGaps(o);
  let y = AREA.y + notesH - 16;
  if (g) {
    text(
      "A-ANNO-NOTE",
      `Plot ${g.plotAreaM2} m2; the house covers ${g.coveragePct}% of it. Gaps: front ${g.front.toFixed(1)} m, back ${g.back.toFixed(1)} m, left ${g.left.toFixed(1)} m, right ${g.right.toFixed(1)} m.${g.inside ? "" : " THE HOUSE CROSSES THE PLOT EDGE."}`,
      AREA.x + 2,
      y,
      2.3,
    );
    y -= 4.4;
  }
  for (const l of SITE_NOTES) {
    text("A-ANNO-NOTE", l, AREA.x + 2, y, 2.1);
    y -= 3.8;
  }
}

/* ------------------------------------------------- architect hand-off */

/** What the drawing set leaves to licensed professionals. */
export const NOT_COVERED = [
  "Boundary and topographic survey of the actual plot (licensed surveyor).",
  "Soil investigation, and structural design and calculations (registered engineer).",
  "Water, drainage or septic, electrical and fire safety design.",
  "Full National Building Code 2024 check, including stairs, access and fire escape.",
  "County planning and building plan approval, and any NCA or NEMA steps that apply.",
] as const;

export const REVIEW_ITEMS = [
  "Room layout, sizes and heights",
  "Doors, windows, light and ventilation",
  "Items flagged BELOW on sheet A-602",
  "Site plan against the survey and county building lines",
  "Foundation and structure, with the engineer",
  "Roof, services and finishes",
] as const;

/**
 * A plain-text brief to send to an architect with the DXF: what the set is,
 * what it assumes, what it flags and what it leaves out. Built from the
 * drawing only; nothing is generated by an AI model.
 */
export function architectBrief(o: DxfDrawingInput): string {
  const q = drawingQuantities(o);
  const code = codeChecks(o);
  const t = codeTally(code);
  const g = siteGaps(o);
  const lines = [
    `Concept house for review: ${o.title}`,
    o.place ? `Site point: ${o.place} (map point, not a surveyed position)` : null,
    `Drawn ${o.issued} by HALISIA from its 3D concept house. Concept draft, not for construction.`,
    "",
    "What I am sending",
    `- Editable CAD drawings (DXF, millimetres, ${sheetList(o).length} A3 sheets on named layers): ${sheetList(
      o,
    )
      .map((s) => s.no)
      .join(", ")}.`,
    `- Floor area about ${q.floorAreaM2.toFixed(1)} m2; ${q.doors} doors, ${q.windows} windows; wall height ${q.wallHeightM.toFixed(2)} m.`,
    `- Suggested foundation: ${o.foundation.name}.`,
    g && o.plot
      ? `- Plot ${o.plot.widthM.toFixed(1)} x ${o.plot.depthM.toFixed(1)} m as chosen in Plot Planner (not surveyed). Gaps to the edges: front ${g.front.toFixed(1)} m, back ${g.back.toFixed(1)} m, left ${g.left.toFixed(1)} m, right ${g.right.toFixed(1)} m; coverage ${g.coveragePct}%.`
      : null,
    "",
    `Indicative National Building Code 2024 checks (sheet A-602): ${t.meets} meet, ${t.below} below, ${t.notAssessed} not assessed.`,
    ...code
      .filter((c) => c.status === "below")
      .map(
        (c) =>
          `- Below: ${c.item}, para. ${c.para} ${c.rule}: needs ${c.required}, drawn ${c.found}.`,
      ),
    "",
    "Not covered, please advise",
    ...NOT_COVERED.map((l) => `- ${l}`),
    "",
    "Please review",
    ...REVIEW_ITEMS.map((l) => `- ${l}`),
    "",
    "Sheet A-603 has space for your comments and sign-off.",
  ];
  return lines.filter((l): l is string => l !== null).join("\n");
}

function sheetReview(sh: Sheet, o: DxfDrawingInput, code: CodeCheck[]) {
  const { e, p, text } = sh;
  let y = AREA.y + AREA.h - 6;
  text("A-ANNO-NOTE", "REVIEW NOTES FOR THE ARCHITECT", AREA.x, y, 3.6);
  y -= 6;
  for (const l of [
    "This set was drawn by software from a 3D concept house. It shows a layout, sizes and a foundation suggestion",
    "to start a design from. It is not a design, a survey or an approval, and is not for construction.",
  ]) {
    text("A-ANNO-NOTE", l, AREA.x, y, 2.3);
    y -= 4.2;
  }
  y -= 3;
  const below = code.filter((c) => c.status === "below");
  text("A-ANNO-NOTE", `FLAGGED ON SHEET A-602 (${below.length})`, AREA.x, y, 2.8);
  y -= 5;
  for (const c of below.slice(0, 8)) {
    text(
      "A-ANNO-NOTE",
      `- ${c.item}: ${c.rule} (para. ${c.para}) needs ${c.required}, drawn ${c.found}`,
      AREA.x + 2,
      y,
      2.1,
    );
    y -= 3.8;
  }
  if (below.length > 8) {
    text("A-ANNO-NOTE", `- and ${below.length - 8} more on sheet A-602`, AREA.x + 2, y, 2.1);
    y -= 3.8;
  }
  if (!below.length) {
    text(
      "A-ANNO-NOTE",
      "- None of the indicative checks read below the Code figures.",
      AREA.x + 2,
      y,
      2.1,
    );
    y -= 3.8;
  }
  y -= 3;
  text("A-ANNO-NOTE", "NOT COVERED BY THIS SET", AREA.x, y, 2.8);
  y -= 5;
  for (const l of NOT_COVERED) {
    text("A-ANNO-NOTE", `- ${l}`, AREA.x + 2, y, 2.1);
    y -= 3.8;
  }
  if (!o.plot) {
    text(
      "A-ANNO-NOTE",
      "- Site plan: open the house from Plot Planner to add one.",
      AREA.x + 2,
      y,
      2.1,
    );
    y -= 3.8;
  }
  y -= 3;
  text("A-ANNO-NOTE", "REVIEW CHECKLIST", AREA.x, y, 2.8);
  y -= 5;
  const box = 3;
  for (const l of REVIEW_ITEMS) {
    e.rect("A-SCHD", ...p(AREA.x + 2, y - 0.6), ...p(AREA.x + 2 + box, y - 0.6 + box));
    text("A-ANNO-NOTE", l, AREA.x + 8, y, 2.2);
    text("A-ANNO-NOTE", "Notes:", AREA.x + 110, y, 2.2);
    e.line("A-SCHD", p(AREA.x + 122, y - 0.6), p(AREA.x + AREA.w, y - 0.6));
    y -= 5.4;
  }
  // Sign-off panel along the bottom.
  const top = AREA.y + 34;
  e.rect("A-SCHD", ...p(AREA.x, AREA.y), ...p(AREA.x + AREA.w, top));
  text("A-ANNO-NOTE", "ARCHITECT'S REVIEW", AREA.x + 3, top - 5, 2.8);
  const fields = [
    "Reviewed by",
    "Registration no. (BORAQS)",
    "Date",
    "Result: [ ] proceed to design   [ ] revise   [ ] not suitable",
  ];
  let fy = top - 11;
  for (const f of fields) {
    text("A-ANNO-NOTE", f, AREA.x + 3, fy, 2.2);
    if (!f.startsWith("Result"))
      e.line("A-SCHD", p(AREA.x + 48, fy - 0.6), p(AREA.x + 150, fy - 0.6));
    fy -= 6;
  }
  text("A-ANNO-NOTE", "Comments", AREA.x + 158, top - 11, 2.2);
}

export function buildDrawingDxf(o: DxfDrawingInput): string {
  const m = model(o);
  const doc = new DxfDocument();
  for (const l of LAYERS)
    doc.addLayer({
      name: l.name,
      color: l.color,
      lineType: "lineType" in l ? l.lineType : undefined,
    });
  defineBlocks(doc);
  const bb = drawnBounds(m, o);
  const planW = bb.maxX - bb.minX + 7;
  const planH = bb.maxZ - bb.minZ + 7;
  const sPlan = dxfScale(planW, planH + 1.5);
  const sRoof = dxfScale(m.L + 2 * m.roof.eaveM + 5, m.W + 2 * m.roof.eaveM + 6);
  const tall =
    Math.max(m.masonry ? m.H + m.roof.riseM : m.levelH * o.levels, 3) + Math.max(0, m.plinth) + 3;
  const sElev = Math.max(dxfScale(Math.max(m.L, m.W) + 8, 2 * tall + 4), sPlan);
  const deep = tall + TYPICAL.footingDepth + 1.5;
  const sSect = Math.max(dxfScale(Math.max(m.L, m.W) + 9, 2 * deep + 8), sPlan);
  const sFound = dxfScale(planW, planH + 6);
  const code = codeChecks(o);
  const sSite = o.plot
    ? (() => {
        const sp = siteSpan(m, o, o.plot);
        return dxfScale(sp.maxX - sp.minX + 8, sp.maxZ - sp.minZ + 6, AREA.w, AREA.h - 38);
      })()
    : sPlan;
  const parts: Array<[SheetDef, number, (sh: Sheet) => void]> = [
    [SHEETS[0], sPlan, (sh) => sheetCover(sh, o, drawingChecks(o), code)],
    [SHEETS[1], sPlan, (sh) => sheetPlan(sh, m, o)],
    [SHEETS[2], sRoof, (sh) => sheetRoof(sh, m, o)],
    ...(o.plot
      ? [
          [SITE_SHEET, sSite, (sh: Sheet) => sheetSite(sh, m, o)] as [
            SheetDef,
            number,
            (sh: Sheet) => void,
          ],
        ]
      : []),
    [SHEETS[3], sElev, (sh) => sheetElevations(sh, m, o, ["south", "north"])],
    [SHEETS[4], sElev, (sh) => sheetElevations(sh, m, o, ["east", "west"])],
    [SHEETS[5], sSect, (sh) => sheetSections(sh, m, o)],
    [SHEETS[6], sFound, (sh) => sheetFoundation(sh, m, o)],
    [SHEETS[7], sPlan, (sh) => sheetSchedules(sh, m, o)],
    [SHEETS[8], sPlan, (sh) => sheetCode(sh, code)],
    [SHEETS[9], sPlan, (sh) => sheetReview(sh, o, code)],
  ];
  const gap = 50; // paper mm between sheets
  let ox = 0;
  parts.forEach(([q, sc, draw], i) => {
    const sh = frame(doc, ox, sc, q.no, q.title, o, i, parts.length);
    ox += (PAPER.w + gap) * sc;
    draw(sh);
  });
  return doc.toString();
}
