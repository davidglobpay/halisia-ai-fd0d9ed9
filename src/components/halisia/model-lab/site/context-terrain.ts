/**
 * The land around the site: a 1.6 km square of real hills and valleys from
 * the free AWS Terrain Tiles (Terrarium PNG, Mapzen / Linux Foundation, no
 * key), so the plot is seen in its landscape rather than on a flat table.
 *
 * The plot itself keeps its own elevation grid (site-terrain.ts). Here the
 * surroundings are levelled to it, blended at the edge, and may be shown with
 * relief exaggerated for readability; that is labelled wherever it is used.
 *
 * Pure parts (decoding, tile maths, blending) are unit tested; fetching is
 * injected.
 */
import { heightAt, type SiteTerrain } from "./site-terrain";

export const CONTEXT_SPAN_M = 1600;
export const CONTEXT_GRID_N = 97;
export const CONTEXT_ZOOM = 14;
const M_PER_DEG_LAT = 111_320;

export const TERRAIN_TILE_URL = (z: number, x: number, y: number) =>
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

export const CONTEXT_CREDIT =
  "Surrounding terrain: Terrain Tiles on AWS (Mapzen, SRTM and other open DEMs, ~30 m in Kenya).";

/** Metres above sea level from one Terrarium pixel. */
export function decodeTerrarium(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Global pixel position (Web Mercator, 256 px tiles) of a lat/lng at a zoom. */
export function worldPixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const n = 2 ** zoom * 256;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return {
    x: ((lng + 180) / 360) * n,
    y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n,
  };
}

/** Lat/lng of a point x metres east and z metres south of the origin. */
export function offsetLatLng(lat: number, lng: number, x: number, z: number) {
  return {
    lat: lat - z / M_PER_DEG_LAT,
    lng: lng + x / (M_PER_DEG_LAT * Math.max(0.01, Math.cos((lat * Math.PI) / 180))),
  };
}

/** Tiles needed to cover a square of `spanM` centred on the point. */
export function tilesFor(lat: number, lng: number, spanM: number, zoom: number) {
  const a = offsetLatLng(lat, lng, -spanM / 2, -spanM / 2);
  const b = offsetLatLng(lat, lng, spanM / 2, spanM / 2);
  const pa = worldPixel(a.lat, a.lng, zoom);
  const pb = worldPixel(b.lat, b.lng, zoom);
  const out: Array<{ x: number; y: number }> = [];
  for (let ty = Math.floor(pa.y / 256); ty <= Math.floor(pb.y / 256); ty++)
    for (let tx = Math.floor(pa.x / 256); tx <= Math.floor(pb.x / 256); tx++)
      out.push({ x: tx, y: ty });
  return out;
}

export type TilePixels = { x: number; y: number; data: Uint8ClampedArray };
export type TileFetcher = (z: number, x: number, y: number) => Promise<Uint8ClampedArray | null>;

export type ContextTerrain = {
  spanM: number;
  n: number;
  /** Metres, levelled so the plot square averages 0; [row north→south][col west→east]. */
  heights: number[][];
  /** Highest minus lowest point in the square, metres. */
  reliefM: number;
};

/** Sample a grid over the square from decoded tiles (bilinear between pixels). */
export function sampleGrid(
  lat: number,
  lng: number,
  spanM: number,
  n: number,
  zoom: number,
  tiles: readonly TilePixels[],
): number[][] | null {
  const byKey = new Map(tiles.map((t) => [`${t.x}/${t.y}`, t.data]));
  const px = (gx: number, gy: number): number | null => {
    const tx = Math.floor(gx / 256);
    const ty = Math.floor(gy / 256);
    const d = byKey.get(`${tx}/${ty}`);
    if (!d) return null;
    const ix = Math.min(255, Math.max(0, Math.floor(gx - tx * 256)));
    const iy = Math.min(255, Math.max(0, Math.floor(gy - ty * 256)));
    const o = (iy * 256 + ix) * 4;
    return decodeTerrarium(d[o], d[o + 1], d[o + 2]);
  };
  const out: number[][] = [];
  for (let r = 0; r < n; r++) {
    const row: number[] = [];
    for (let c = 0; c < n; c++) {
      const x = (c / (n - 1) - 0.5) * spanM;
      const z = (r / (n - 1) - 0.5) * spanM;
      const ll = offsetLatLng(lat, lng, x, z);
      const p = worldPixel(ll.lat, ll.lng, zoom);
      const fx = p.x - 0.5;
      const fy = p.y - 0.5;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const v00 = px(x0, y0);
      const v10 = px(x0 + 1, y0);
      const v01 = px(x0, y0 + 1);
      const v11 = px(x0 + 1, y0 + 1);
      if (v00 == null || v10 == null || v01 == null || v11 == null) return null;
      const tx = fx - x0;
      const ty = fy - y0;
      const a = v00 + (v10 - v00) * tx;
      const b = v01 + (v11 - v01) * tx;
      row.push(a + (b - a) * ty);
    }
    out.push(row);
  }
  return out;
}

/** Level the grid so the plot square (±innerHalf) averages 0, like the plot terrain. */
export function levelToPlot(grid: number[][], spanM: number, innerHalf: number): ContextTerrain {
  const n = grid.length;
  let sum = 0;
  let cnt = 0;
  let lo = Infinity;
  let hi = -Infinity;
  grid.forEach((row, r) =>
    row.forEach((v, c) => {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
      const x = (c / (n - 1) - 0.5) * spanM;
      const z = (r / (n - 1) - 0.5) * spanM;
      if (Math.abs(x) <= innerHalf && Math.abs(z) <= innerHalf) {
        sum += v;
        cnt++;
      }
    }),
  );
  const mean = cnt ? sum / cnt : grid[(n - 1) >> 1][(n - 1) >> 1];
  return { spanM, n, heights: grid.map((row) => row.map((v) => v - mean)), reliefM: hi - lo };
}

const asTerrain = (c: ContextTerrain): SiteTerrain => ({
  kind: "terrain",
  n: c.n,
  spanM: c.spanM,
  heights: c.heights,
  meanM: 0,
  reliefM: c.reliefM,
  dataset: "Terrain Tiles on AWS",
  resolution: "~30 m",
});

/**
 * Ground height anywhere: the plot's own terrain inside the plot square, the
 * surroundings outside (relief × `exaggeration`), blended over `blendM`.
 */
export function groundAtFactory(
  plot: SiteTerrain | null,
  context: ContextTerrain | null,
  exaggeration = 1,
  blendM = 30,
): (x: number, z: number) => number {
  const inner = plot && plot.kind === "terrain" ? plot.spanM / 2 : 100;
  const ct = context ? asTerrain(context) : null;
  const k = Math.min(4, Math.max(1, exaggeration));
  return (x, z) => {
    const d = Math.max(Math.abs(x), Math.abs(z));
    const own = plot ? heightAt(plot, x, z) : 0;
    if (!ct || d <= inner) return own;
    const outer = heightAt(ct, x, z) * k;
    const t = Math.min(1, (d - inner) / blendM);
    const s = t * t * (3 - 2 * t);
    return own + (outer - own) * s;
  };
}

/** Fetch and decode the tiles, then sample and level the grid. Null when any tile is missing. */
export async function loadContextTerrain(
  lat: number,
  lng: number,
  innerHalf: number,
  fetchTile: TileFetcher,
  spanM = CONTEXT_SPAN_M,
  n = CONTEXT_GRID_N,
  zoom = CONTEXT_ZOOM,
): Promise<ContextTerrain | null> {
  const need = tilesFor(lat, lng, spanM, zoom);
  if (need.length > 9) return null;
  const tiles = await Promise.all(
    need.map(async (t) => {
      const data = await fetchTile(zoom, t.x, t.y).catch(() => null);
      return data && data.length === 256 * 256 * 4 ? { ...t, data } : null;
    }),
  );
  if (tiles.some((t) => !t)) return null;
  const grid = sampleGrid(lat, lng, spanM, n, zoom, tiles as TilePixels[]);
  if (!grid || grid.flat().some((v) => !Number.isFinite(v) || v < -500 || v > 9000)) return null;
  return levelToPlot(grid, spanM, innerHalf);
}

/** Browser tile fetcher: PNG → RGBA pixels. */
export const browserTileFetcher: TileFetcher = async (z, x, y) => {
  const res = await fetch(TERRAIN_TILE_URL(z, x, y), { mode: "cors" });
  if (!res.ok) return null;
  const bmp = await createImageBitmap(await res.blob(), {
    colorSpaceConversion: "none",
    premultiplyAlpha: "none",
  });
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(bmp, 0, 0, 256, 256);
  bmp.close();
  return g.getImageData(0, 0, 256, 256).data;
};
