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
  { no: "A-601", title: "Door, window and room schedules; quantities" },
] as const;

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
  text(T, `${index + 1} of ${SHEETS.length}`, W - M - 5, y, 2.5, "right");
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
  "National Building Code 2024 (room sizes, ventilation, stairs, fire, access)",
  "County zoning, plot coverage, plot ratio and building lines (setbacks)",
  "Structure: foundations, beams, roof trusses (needs an engineer)",
  "Plumbing, drainage, septic or sewer, electrical and water supply",
  "The legal boundary, beacons and the site's levels (needs a licensed surveyor)",
];

/* ------------------------------------------------------- cover, schedules */

function sheetCover(sh: Sheet, o: DrawingSetInput, checks: DrawingCheck[]) {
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
  for (const q of SHEETS) {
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

/* ------------------------------------------------------------------ main */

/** Build the editable drawing set as DXF text (AutoCAD R12, millimetres). */
export function buildDrawingDxf(o: DrawingSetInput): string {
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
  const scales = [sPlan, sPlan, sRoof, sElev, sElev, sPlan];
  const gap = 50; // paper mm between sheets
  let ox = 0;
  const sheets = SHEETS.map((q, i) => {
    const sh = frame(doc, ox, scales[i], q.no, q.title, o, i);
    ox += (PAPER.w + gap) * scales[i];
    return sh;
  });
  sheetCover(sheets[0], o, drawingChecks(o));
  sheetPlan(sheets[1], m, o);
  sheetRoof(sheets[2], m, o);
  sheetElevations(sheets[3], m, o, ["south", "north"]);
  sheetElevations(sheets[4], m, o, ["east", "west"]);
  sheetSchedules(sheets[5], m, o);
  return doc.toString();
}
