/**
 * OpenStreetMap buildings and roads from OpenFreeMap vector tiles
 * (OpenMapTiles schema, free, no key, served from a CDN), decoded in the
 * browser. A small Mapbox Vector Tile decoder lives here so no new package
 * is needed. Pure parts are unit tested; fetching is injected.
 */
import type { InfraKind, InfraLine, NearbyBuilding } from "./site-context";

export const OPENFREEMAP_TILEJSON = "https://tiles.openfreemap.org/planet";
export const TILE_ZOOM = 14;
export const TILES_CREDIT =
  "OpenFreeMap · © OpenMapTiles · Data © OpenStreetMap contributors (ODbL)";
/** OpenMapTiles shows a building with no height or floors at this height. */
export const OMT_DEFAULT_HEIGHT_M = 5;
/** What HALISIA draws for a building with no mapped height (one storey, labelled as unknown). */
export const UNKNOWN_HEIGHT_M = 3;
export const MAX_TILE_BUILDINGS = 6000;

// ---------------------------------------------------------------- protobuf

class Reader {
  pos = 0;
  constructor(public buf: Uint8Array) {}
  get done() {
    return this.pos >= this.buf.length;
  }
  varint(): number {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      if (this.pos >= this.buf.length) throw new Error("truncated varint");
      b = this.buf[this.pos++];
      result += (b & 0x7f) * 2 ** shift;
      shift += 7;
    } while (b & 0x80);
    return result;
  }
  bytes(): Uint8Array {
    const len = this.varint();
    const out = this.buf.subarray(this.pos, this.pos + len);
    this.pos += len;
    return out;
  }
  skip(wire: number) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.varint();
    else if (wire === 5) this.pos += 4;
    else throw new Error(`unsupported wire type ${wire}`);
  }
}

const zigzag = (n: number) => (n % 2 === 1 ? -(n + 1) / 2 : n / 2);
const utf8 = typeof TextDecoder !== "undefined" ? new TextDecoder() : null;

function packed(bytes: Uint8Array): number[] {
  const r = new Reader(bytes);
  const out: number[] = [];
  while (!r.done) out.push(r.varint());
  return out;
}

function readValue(bytes: Uint8Array): string | number | boolean | null {
  const r = new Reader(bytes);
  let v: string | number | boolean | null = null;
  while (!r.done) {
    const tag = r.varint();
    const field = tag >> 3;
    const wire = tag & 7;
    if (field === 1 && wire === 2) v = utf8 ? utf8.decode(r.bytes()) : "";
    else if (field === 2 && wire === 5) {
      v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 4).getFloat32(0, true);
      r.pos += 4;
    } else if (field === 3 && wire === 1) {
      v = new DataView(r.buf.buffer, r.buf.byteOffset + r.pos, 8).getFloat64(0, true);
      r.pos += 8;
    } else if ((field === 4 || field === 5) && wire === 0) v = r.varint();
    else if (field === 6 && wire === 0) v = zigzag(r.varint());
    else if (field === 7 && wire === 0) v = r.varint() !== 0;
    else r.skip(wire);
  }
  return v;
}

export type TileFeature = {
  type: number; // 1 point, 2 line, 3 polygon
  props: Record<string, string | number | boolean | null>;
  /** Rings or lines in tile units (0..extent), y down. */
  geometry: Array<Array<[number, number]>>;
};
export type TileLayer = { name: string; extent: number; features: TileFeature[] };

export function decodeGeometry(cmds: number[]): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [];
  let x = 0;
  let y = 0;
  let cur: Array<[number, number]> | null = null;
  let i = 0;
  while (i < cmds.length) {
    const c = cmds[i++];
    const id = c & 7;
    const count = c >> 3;
    if (id === 1 || id === 2) {
      for (let k = 0; k < count; k++) {
        x += zigzag(cmds[i++]);
        y += zigzag(cmds[i++]);
        if (id === 1) {
          cur = [];
          out.push(cur);
        }
        cur?.push([x, y]);
      }
    } else if (id === 7) {
      if (cur && cur.length) cur.push([cur[0][0], cur[0][1]]);
    } else break;
  }
  return out;
}

/** Decodes the named layers of one tile (others are skipped). */
export function decodeTile(buf: Uint8Array, wanted: ReadonlySet<string>): TileLayer[] {
  const r = new Reader(buf);
  const layers: TileLayer[] = [];
  while (!r.done) {
    const tag = r.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) {
      r.skip(tag & 7);
      continue;
    }
    const lr = new Reader(r.bytes());
    let name = "";
    let extent = 4096;
    const keys: string[] = [];
    const values: Array<string | number | boolean | null> = [];
    const raw: Array<{ type: number; tags: number[]; geom: number[] }> = [];
    while (!lr.done) {
      const t = lr.varint();
      const f = t >> 3;
      const w = t & 7;
      if (f === 1 && w === 2) name = utf8 ? utf8.decode(lr.bytes()) : "";
      else if (f === 3 && w === 2) keys.push(utf8 ? utf8.decode(lr.bytes()) : "");
      else if (f === 4 && w === 2) values.push(readValue(lr.bytes()));
      else if (f === 5 && w === 0) extent = lr.varint();
      else if (f === 2 && w === 2) {
        const fr = new Reader(lr.bytes());
        const feat = { type: 0, tags: [] as number[], geom: [] as number[] };
        while (!fr.done) {
          const ft = fr.varint();
          const ff = ft >> 3;
          const fw = ft & 7;
          if (ff === 2 && fw === 2) feat.tags = packed(fr.bytes());
          else if (ff === 3 && fw === 0) feat.type = fr.varint();
          else if (ff === 4 && fw === 2) feat.geom = packed(fr.bytes());
          else fr.skip(fw);
        }
        raw.push(feat);
      } else lr.skip(w);
    }
    if (!wanted.has(name)) continue;
    const features = raw.map((ft) => {
      const props: TileFeature["props"] = {};
      for (let k = 0; k + 1 < ft.tags.length; k += 2)
        props[keys[ft.tags[k]]] = values[ft.tags[k + 1]];
      return { type: ft.type, props, geometry: decodeGeometry(ft.geom) };
    });
    layers.push({ name, extent, features });
  }
  return layers;
}

// ---------------------------------------------------------------- tile maths

const M_PER_DEG_LAT = 111_320;

export function lngLatToTile(lat: number, lng: number, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}

export function tileToLngLat(tx: number, ty: number, z: number): { lat: number; lng: number } {
  const n = 2 ** z;
  const lng = (tx / n) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  return { lat, lng };
}

/** Tiles at zoom z covering a square of ±radiusM around the point. */
export function tilesAround(lat: number, lng: number, radiusM: number, z = TILE_ZOOM) {
  const dLat = radiusM / M_PER_DEG_LAT;
  const dLng = radiusM / (M_PER_DEG_LAT * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  const a = lngLatToTile(lat + dLat, lng - dLng, z);
  const b = lngLatToTile(lat - dLat, lng + dLng, z);
  const out: Array<{ x: number; y: number }> = [];
  for (let y = Math.floor(a.y); y <= Math.floor(b.y); y++)
    for (let x = Math.floor(a.x); x <= Math.floor(b.x); x++) out.push({ x, y });
  return out;
}

function ringArea(ring: Array<[number, number]>): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++)
    s += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return s / 2;
}

const ROAD_CLASS: Record<string, [InfraKind, number]> = {
  motorway: ["major", 14],
  trunk: ["major", 12],
  primary: ["major", 10],
  secondary: ["road", 8],
  tertiary: ["road", 7],
  minor: ["minor", 5],
  service: ["minor", 3.5],
  track: ["track", 3],
  path: ["path", 1.5],
  rail: ["rail", 3],
  transit: ["rail", 3],
};

/** Buildings and roads from decoded tiles, in lat/lng. */
export function featuresFromTiles(
  tiles: ReadonlyArray<{ x: number; y: number; z: number; layers: TileLayer[] }>,
  opts: { centre?: { lat: number; lng: number }; radiusM?: number; maxBuildings?: number } = {},
): { buildings: NearbyBuilding[]; lines: InfraLine[] } {
  const maxBuildings = opts.maxBuildings ?? MAX_TILE_BUILDINGS;
  const c = opts.centre;
  const mLng = c ? M_PER_DEG_LAT * Math.cos((c.lat * Math.PI) / 180) : 0;
  const dist = (p: { lat: number; lng: number }) =>
    c ? Math.hypot((p.lng - c.lng) * mLng, (p.lat - c.lat) * M_PER_DEG_LAT) : 0;
  const within = (p: { lat: number; lng: number }, extra: number) =>
    !c || opts.radiusM === undefined || dist(p) <= opts.radiusM + extra;
  const buildings: NearbyBuilding[] = [];
  const lines: InfraLine[] = [];
  let id = 1;
  for (const t of tiles) {
    for (const layer of t.layers) {
      const toLL = (p: [number, number]) =>
        tileToLngLat(t.x + p[0] / layer.extent, t.y + p[1] / layer.extent, t.z);
      for (const f of layer.features) {
        if (layer.name === "building" && f.type === 3) {
          if (f.props.hide_3d === true) continue;
          const h = Number(f.props.render_height);
          const known = Number.isFinite(h) && h > 0 && h !== OMT_DEFAULT_HEIGHT_M;
          const heightM = known ? Math.min(250, Math.max(2.5, h)) : UNKNOWN_HEIGHT_M;
          for (const ring of f.geometry) {
            // Outer rings only (positive area in tile space); courtyards are not cut out.
            if (ring.length < 4 || ringArea(ring) <= 0) continue;
            const pts = ring.slice(0, -1).map(toLL);
            const centroid = {
              lat: pts.reduce((a, p) => a + p.lat, 0) / pts.length,
              lng: pts.reduce((a, p) => a + p.lng, 0) / pts.length,
            };
            if (!within(centroid, 10)) continue;
            buildings.push({
              id: id++,
              ring: pts,
              heightM,
              heightSource: known ? "height" : "default",
            });
            if (buildings.length >= maxBuildings) return { buildings, lines };
          }
        } else if (layer.name === "transportation" && f.type === 2) {
          const cls = String(f.props.class ?? "");
          const style = ROAD_CLASS[cls];
          if (!style) continue;
          for (const line of f.geometry) {
            if (line.length < 2) continue;
            const pts = line.map(toLL);
            if (!pts.some((p) => within(p, 60))) continue;
            lines.push({
              id: id++,
              kind: style[0],
              widthM: style[1],
              name: null,
              points: pts,
            });
          }
        }
      }
    }
  }
  return { buildings, lines };
}

// ---------------------------------------------------------------- fetching

let templatePromise: Promise<string> | null = null;

async function tileTemplate(fetchJson: (url: string) => Promise<unknown>): Promise<string> {
  if (!templatePromise) {
    templatePromise = fetchJson(OPENFREEMAP_TILEJSON).then((j) => {
      const t = (j as { tiles?: string[] })?.tiles?.[0];
      if (!t || !t.startsWith("https://"))
        throw new Error("No tile address in OpenFreeMap's TileJSON");
      return t;
    });
    templatePromise.catch(() => (templatePromise = null));
  }
  return templatePromise;
}

export async function loadTileFeatures(
  lat: number,
  lng: number,
  radiusM: number,
  io: {
    fetchJson: (url: string) => Promise<unknown>;
    fetchBytes: (url: string) => Promise<Uint8Array | null>;
  },
): Promise<{ buildings: NearbyBuilding[]; lines: InfraLine[] }> {
  const template = await tileTemplate(io.fetchJson);
  const need = tilesAround(lat, lng, radiusM + 40);
  if (need.length > 9) throw new Error("Area too large for one view");
  const wanted = new Set(["building", "transportation"]);
  const decoded = await Promise.all(
    need.map(async (t) => {
      const url = template
        .replace("{z}", String(TILE_ZOOM))
        .replace("{x}", String(t.x))
        .replace("{y}", String(t.y));
      const bytes = await io.fetchBytes(url);
      if (!bytes) throw new Error("A map tile could not be loaded");
      return { ...t, z: TILE_ZOOM, layers: bytes.length ? decodeTile(bytes, wanted) : [] };
    }),
  );
  return featuresFromTiles(decoded, { centre: { lat, lng }, radiusM });
}

export const browserTileIo = {
  fetchJson: async (url: string) => {
    const r = await fetch(url, { mode: "cors" });
    if (!r.ok) throw new Error(`TileJSON ${r.status}`);
    return r.json();
  },
  fetchBytes: async (url: string) => {
    const r = await fetch(url, { mode: "cors" });
    if (r.status === 204 || r.status === 404) return new Uint8Array(0);
    if (!r.ok) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    // Some hosts send gzipped tiles without a Content-Encoding header.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream !== "undefined") {
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }
    return bytes;
  },
};
