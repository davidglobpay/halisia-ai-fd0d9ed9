/**
 * A small, dependency-free writer for ASCII DXF (AutoCAD R12, AC1009).
 *
 * R12 is the most widely read DXF dialect: AutoCAD, BricsCAD, DraftSight,
 * LibreCAD, QCAD and FreeCAD all open it. It needs no object handles, so the
 * file can be written in one pass. The writer supports what an editable
 * drawing set needs: named layers with colours and line types, reusable
 * blocks (inserted with scale and rotation), lines, polylines, circles,
 * arcs and single-line text.
 *
 * Units are whatever the caller draws in; the architectural set draws in
 * millimetres. Text is limited to printable ASCII so every reader shows it.
 */

export type LineType = "CONTINUOUS" | "DASHED" | "CENTER" | "HIDDEN";

export type Layer = {
  name: string;
  /** AutoCAD Colour Index, 1–255 (1 red, 2 yellow, 3 green, 4 cyan, 5 blue, 6 magenta, 7 white/black, 8 grey). */
  color: number;
  lineType?: LineType;
};

export type TextAlign = "left" | "center" | "right";

type Pt = [number, number];

/** Line type patterns in drawing units (millimetres at 1:1). */
const PATTERNS: Record<LineType, { desc: string; dashes: number[] }> = {
  CONTINUOUS: { desc: "Solid line", dashes: [] },
  DASHED: { desc: "Dashed __ __ __", dashes: [300, -150] },
  HIDDEN: { desc: "Hidden _ _ _", dashes: [150, -75] },
  CENTER: { desc: "Center ____ _ ____", dashes: [800, -150, 150, -150] },
};

/** Keep a number short and finite; DXF readers reject NaN and Infinity. */
export function num(v: number): string {
  if (!Number.isFinite(v)) throw new Error(`DXF value is not a finite number: ${v}`);
  const r = Math.round(v * 1000) / 1000;
  return Object.is(r, -0) ? "0" : String(r);
}

/** Printable ASCII only, no line breaks: what every DXF reader shows the same way. */
export function dxfText(s: string): string {
  return s
    .replace(/²/g, "2")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/×/g, "x")
    .replace(/±/g, "+/-")
    .replace(/[^\x20-\x7e]/g, "")
    .trim();
}

/** Builds the entity list of one block or of model space. */
export class DxfEntities {
  readonly out: string[] = [];

  private g(code: number, value: string | number) {
    this.out.push(String(code), typeof value === "number" ? num(value) : value);
  }

  private head(type: string, layer: string) {
    this.g(0, type);
    this.g(8, layer);
  }

  line(layer: string, a: Pt, b: Pt) {
    this.head("LINE", layer);
    this.g(10, a[0]);
    this.g(20, a[1]);
    this.g(30, 0);
    this.g(11, b[0]);
    this.g(21, b[1]);
    this.g(31, 0);
  }

  /** An open or closed 2D polyline. */
  polyline(layer: string, pts: Pt[], closed = false) {
    if (pts.length < 2) return;
    this.head("POLYLINE", layer);
    this.g(66, 1);
    this.g(10, 0);
    this.g(20, 0);
    this.g(30, 0);
    this.g(70, closed ? 1 : 0);
    for (const p of pts) {
      this.head("VERTEX", layer);
      this.g(10, p[0]);
      this.g(20, p[1]);
      this.g(30, 0);
    }
    this.head("SEQEND", layer);
  }

  rect(layer: string, x0: number, y0: number, x1: number, y1: number) {
    this.polyline(
      layer,
      [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      true,
    );
  }

  circle(layer: string, c: Pt, r: number) {
    this.head("CIRCLE", layer);
    this.g(10, c[0]);
    this.g(20, c[1]);
    this.g(30, 0);
    this.g(40, r);
  }

  /** Arc from `a0` to `a1` degrees, counter-clockwise. */
  arc(layer: string, c: Pt, r: number, a0: number, a1: number) {
    this.head("ARC", layer);
    this.g(10, c[0]);
    this.g(20, c[1]);
    this.g(30, 0);
    this.g(40, r);
    this.g(50, a0);
    this.g(51, a1);
  }

  text(layer: string, s: string, at: Pt, height: number, align: TextAlign = "left", rot = 0) {
    const t = dxfText(s);
    if (!t) return;
    this.head("TEXT", layer);
    this.g(10, at[0]);
    this.g(20, at[1]);
    this.g(30, 0);
    this.g(40, height);
    this.g(1, t);
    if (rot) this.g(50, rot);
    if (align !== "left") {
      this.g(72, align === "center" ? 1 : 2);
      this.g(11, at[0]);
      this.g(21, at[1]);
      this.g(31, 0);
    }
  }

  /** Place a block, scaled and rotated about its base point. */
  insert(layer: string, block: string, at: Pt, sx = 1, sy = 1, rot = 0) {
    this.head("INSERT", layer);
    this.g(2, block);
    this.g(10, at[0]);
    this.g(20, at[1]);
    this.g(30, 0);
    if (sx !== 1) this.g(41, sx);
    if (sy !== 1) this.g(42, sy);
    if (rot) this.g(50, rot);
  }
}

/** A whole drawing: layers, blocks and model space. */
export class DxfDocument {
  private layers = new Map<string, Layer>();
  private blocks = new Map<string, DxfEntities>();
  readonly model = new DxfEntities();

  addLayer(l: Layer) {
    if (!/^[A-Za-z0-9_$-]+$/.test(l.name)) throw new Error(`Bad layer name: ${l.name}`);
    this.layers.set(l.name, l);
  }

  /** Define a block once; draw its contents in `draw` around the base point (0, 0). */
  defineBlock(name: string, draw: (e: DxfEntities) => void) {
    if (!/^[A-Za-z0-9_$-]+$/.test(name)) throw new Error(`Bad block name: ${name}`);
    const e = new DxfEntities();
    draw(e);
    this.blocks.set(name, e);
  }

  hasBlock(name: string) {
    return this.blocks.has(name);
  }

  layerNames(): string[] {
    return [...this.layers.keys()];
  }

  /** Extents of model space for the header, so readers open zoomed to the drawing. */
  private extents(): { min: Pt; max: Pt } {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const o = this.model.out;
    for (let i = 0; i + 1 < o.length; i += 2) {
      const c = o[i];
      const v = Number(o[i + 1]);
      if (c === "10" || c === "11") {
        minX = Math.min(minX, v);
        maxX = Math.max(maxX, v);
      } else if (c === "20" || c === "21") {
        minY = Math.min(minY, v);
        maxY = Math.max(maxY, v);
      }
    }
    if (!Number.isFinite(minX)) return { min: [0, 0], max: [1000, 1000] };
    return { min: [minX, minY], max: [maxX, maxY] };
  }

  toString(): string {
    const L: string[] = [];
    const g = (code: number, value: string | number) =>
      L.push(String(code), typeof value === "number" ? num(value) : value);

    const ext = this.extents();
    // Header.
    g(0, "SECTION");
    g(2, "HEADER");
    g(9, "$ACADVER");
    g(1, "AC1009");
    g(9, "$INSBASE");
    g(10, 0);
    g(20, 0);
    g(30, 0);
    g(9, "$EXTMIN");
    g(10, ext.min[0]);
    g(20, ext.min[1]);
    g(30, 0);
    g(9, "$EXTMAX");
    g(10, ext.max[0]);
    g(20, ext.max[1]);
    g(30, 0);
    g(9, "$LTSCALE");
    g(40, 1);
    g(9, "$MEASUREMENT");
    g(70, 1);
    g(0, "ENDSEC");

    // Tables: line types, layers, text style.
    const used = new Set<LineType>(["CONTINUOUS"]);
    for (const l of this.layers.values()) used.add(l.lineType ?? "CONTINUOUS");
    g(0, "SECTION");
    g(2, "TABLES");
    g(0, "TABLE");
    g(2, "LTYPE");
    g(70, used.size);
    for (const t of used) {
      const p = PATTERNS[t];
      g(0, "LTYPE");
      g(2, t);
      g(70, 0);
      g(3, p.desc);
      g(72, 65);
      g(73, p.dashes.length);
      g(
        40,
        p.dashes.reduce((s, d) => s + Math.abs(d), 0),
      );
      for (const d of p.dashes) g(49, d);
    }
    g(0, "ENDTAB");
    g(0, "TABLE");
    g(2, "LAYER");
    g(70, this.layers.size + 1);
    for (const l of [{ name: "0", color: 7 } as Layer, ...this.layers.values()]) {
      g(0, "LAYER");
      g(2, l.name);
      g(70, 0);
      g(62, l.color);
      g(6, l.lineType ?? "CONTINUOUS");
    }
    g(0, "ENDTAB");
    g(0, "TABLE");
    g(2, "STYLE");
    g(70, 1);
    g(0, "STYLE");
    g(2, "STANDARD");
    g(70, 0);
    g(40, 0);
    g(41, 1);
    g(50, 0);
    g(71, 0);
    g(42, 2.5);
    g(3, "txt");
    g(4, "");
    g(0, "ENDTAB");
    g(0, "ENDSEC");

    // Blocks.
    g(0, "SECTION");
    g(2, "BLOCKS");
    for (const [name, e] of this.blocks) {
      g(0, "BLOCK");
      g(8, "0");
      g(2, name);
      g(70, 0);
      g(10, 0);
      g(20, 0);
      g(30, 0);
      g(3, name);
      L.push(...e.out);
      g(0, "ENDBLK");
      g(8, "0");
    }
    g(0, "ENDSEC");

    // Model space.
    g(0, "SECTION");
    g(2, "ENTITIES");
    L.push(...this.model.out);
    g(0, "ENDSEC");
    g(0, "EOF");
    return L.join("\r\n") + "\r\n";
  }
}
