/**
 * Pure helpers for the 3D neighbourhood page: radius choices, the height
 * colour ramp, legend counts and the credits every view must carry.
 *
 * The open-data scene is built from OpenStreetMap footprints and public
 * terrain, so it may be stored, exported and shown in AR or VR. The optional
 * photoreal view streams Google Photorealistic 3D Tiles and may only be shown
 * live, with Google's attribution, never exported or measured.
 */
import type { InfraLine, NearbyBuilding } from "./site-context";

export type NeighbourhoodData = {
  status: "ok" | "unavailable";
  buildings: NearbyBuilding[];
  infrastructure: InfraLine[];
  radiusM: number;
  /** True when the building cap was reached, so some buildings are missing. */
  capped: boolean;
  source: string;
  retrievedAt: string;
};

export const NEIGHBOURHOOD_RADII_M = [250, 500, 800] as const;
export type NeighbourhoodRadius = (typeof NEIGHBOURHOOD_RADII_M)[number];
export const DEFAULT_NEIGHBOURHOOD_RADIUS_M: NeighbourhoodRadius = 500;

/** A radius from user input, snapped to the allowed choices. */
export function parseNeighbourhoodRadius(raw: unknown): NeighbourhoodRadius {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_NEIGHBOURHOOD_RADIUS_M;
  let best: NeighbourhoodRadius = NEIGHBOURHOOD_RADII_M[0];
  for (const r of NEIGHBOURHOOD_RADII_M) if (Math.abs(r - n) < Math.abs(best - n)) best = r;
  return best;
}

/** Parses "lat,lng" (or separate values) into a point inside Kenya's box, else null. */
export function parseKenyaPoint(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const a = Number(lat);
  const b = Number(lng);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  // Kenya's bounding box with a small margin.
  if (a < -5.2 || a > 5.3 || b < 33.5 || b > 42.2) return null;
  return { lat: a, lng: b };
}

export function parseLatLngText(text: string): { lat: number; lng: number } | null {
  const m = text.trim().match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (!m) return null;
  return parseKenyaPoint(m[1], m[2]);
}

/** Starting points people can pick without typing coordinates. */
export const NEIGHBOURHOOD_PRESETS: ReadonlyArray<{ label: string; lat: number; lng: number }> = [
  { label: "Nairobi CBD", lat: -1.2864, lng: 36.8172 },
  { label: "Westlands, Nairobi", lat: -1.2676, lng: 36.8108 },
  { label: "Kilimani, Nairobi", lat: -1.2921, lng: 36.7836 },
  { label: "Mombasa Old Town", lat: -4.0614, lng: 39.6782 },
  { label: "Kisumu CBD", lat: -0.0917, lng: 34.768 },
  { label: "Nakuru town", lat: -0.2833, lng: 36.0667 },
  { label: "Kitengela", lat: -1.4728, lng: 36.9611 },
  { label: "Eldoret town", lat: 0.5143, lng: 35.2698 },
];

/** Height bands for the legend and the colour ramp, metres. */
export const HEIGHT_BANDS: ReadonlyArray<{ upTo: number; label: string; color: number }> = [
  { upTo: 4, label: "Up to 1 floor", color: 0xe9e2d3 },
  { upTo: 10, label: "2–3 floors", color: 0xf2c97d },
  { upTo: 20, label: "4–6 floors", color: 0xe8935a },
  { upTo: 40, label: "7–13 floors", color: 0xc8553d },
  { upTo: Infinity, label: "14+ floors", color: 0x7b2d5b },
];

export function heightBandColor(heightM: number): number {
  for (const b of HEIGHT_BANDS) if (heightM <= b.upTo) return b.color;
  return HEIGHT_BANDS[HEIGHT_BANDS.length - 1].color;
}

/** True when a building's height was mapped (a height or floor count), not estimated. */
export function isRecordedHeight(b: Pick<NearbyBuilding, "heightSource">): boolean {
  return b.heightSource === "height" || b.heightSource === "levels";
}

/** Pale, neutral colour for buildings whose height is not mapped. */
export const UNKNOWN_HEIGHT_COLOR = 0xcfc9bd;

export type NeighbourhoodStats = {
  total: number;
  /** Heights from a mapped height or floor count. */
  recorded: number;
  /** No mapped height: drawn one storey high in a pale, neutral colour. */
  estimated: number;
  tallestM: number | null;
  /** Buildings with a recorded height, per height band, in HEIGHT_BANDS order. */
  bands: number[];
};

export function neighbourhoodStats(buildings: readonly NearbyBuilding[]): NeighbourhoodStats {
  const bands = HEIGHT_BANDS.map(() => 0);
  let recorded = 0;
  let tallest: number | null = null;
  for (const b of buildings) {
    if (!isRecordedHeight(b)) continue;
    recorded++;
    const i = HEIGHT_BANDS.findIndex((band) => b.heightM <= band.upTo);
    bands[i < 0 ? bands.length - 1 : i]++;
    if (b.heightM > (tallest ?? 0)) tallest = b.heightM;
  }
  return {
    total: buildings.length,
    recorded,
    estimated: buildings.length - recorded,
    tallestM: tallest,
    bands,
  };
}

/** Scale that fits a scene of the given radius into a tabletop model of `targetM` across. */
export function tabletopScale(radiusM: number, targetM = 0.6): number {
  return targetM / Math.max(1, radiusM * 2);
}

export const OPEN_DATA_CREDIT =
  "Buildings and roads © OpenStreetMap contributors (ODbL), via OpenFreeMap / OpenMapTiles or the Overpass API. Terrain: Terrain Tiles on AWS (Mapzen, SRTM and other open DEMs).";

export const NEIGHBOURHOOD_DISCLAIMER =
  "Visualisation only. Building shapes and heights are as mapped by volunteers or estimated, and the centre marker is not a boundary, title or survey.";

export const PHOTOREAL_RULES =
  "Google photoreal view: streamed live from Google, shown with Google's attribution. It cannot be downloaded, used offline, measured or placed in AR.";
