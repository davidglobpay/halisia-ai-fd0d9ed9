import { createServerFn } from "@tanstack/react-start";
import { parseCoordInput } from "./request-guards";
import {
  parseOverpassBuildings,
  parseOverpassInfrastructure,
  type InfraLine,
  type NearbyBuilding,
} from "./site-context";
import { parseNeighbourhoodRadius, type NeighbourhoodRadius } from "./neighbourhood-3d";

/**
 * OpenStreetMap buildings and roads for a whole neighbourhood (up to 800 m
 * around a point), for the 3D neighbourhood page. Public and free (Overpass);
 * cached per ~10 m cell and radius for 30 minutes.
 */
const TTL_MS = 30 * 60_000;
const MAX_BYTES = 14 * 1024 * 1024;
const MAX_BUILDINGS = 3000;
const MAX_LINES = 1500;
const UA = "HalisiaAI/1.0 (3D neighbourhood view; contact: hello@halisia.ai)";
const ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];
const cache = new Map<string, { at: number; value: NeighbourhoodData }>();

export type NeighbourhoodData = {
  status: "ok" | "unavailable";
  buildings: NearbyBuilding[];
  infrastructure: InfraLine[];
  radiusM: NeighbourhoodRadius;
  /** True when the building cap was reached, so some buildings are missing. */
  capped: boolean;
  source: string;
  retrievedAt: string;
};

async function overpass(query: string): Promise<unknown | null> {
  for (const ep of ENDPOINTS) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    try {
      const r = await fetch(ep, {
        method: "POST",
        headers: { "Content-Type": "text/plain", "User-Agent": UA },
        body: query,
        signal: controller.signal,
      });
      if (!r.ok) continue;
      const text = await r.text();
      if (text.length > MAX_BYTES) continue;
      return JSON.parse(text);
    } catch {
      /* try the next mirror */
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

export const getNeighbourhood3d = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => {
    const coord = parseCoordInput(input);
    const radiusM = parseNeighbourhoodRadius((input as { radiusM?: unknown } | null)?.radiusM);
    return { lat: coord.lat, lng: coord.lng, radiusM };
  })
  .handler(async ({ data }): Promise<NeighbourhoodData> => {
    const key = `${data.lat.toFixed(4)},${data.lng.toFixed(4)},${data.radiusM}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

    const around = `(around:${data.radiusM},${data.lat},${data.lng})`;
    // Buildings are output first so the element cap never drops them for roads.
    const q =
      `[out:json][timeout:40];way["building"]${around};out tags geom ${MAX_BUILDINGS};` +
      `(way["highway"]${around};way["railway"~"^(rail|light_rail|tram|narrow_gauge)$"]${around};);out tags geom ${MAX_LINES};`;
    const json = await overpass(q);
    const buildings = json ? parseOverpassBuildings(json as never, MAX_BUILDINGS) : [];
    const value: NeighbourhoodData = {
      status: json ? "ok" : "unavailable",
      buildings,
      infrastructure: json ? parseOverpassInfrastructure(json as never, MAX_LINES) : [],
      radiusM: data.radiusM,
      capped: buildings.length >= MAX_BUILDINGS,
      source: "OpenStreetMap contributors (ODbL), via Overpass API",
      retrievedAt: new Date().toISOString(),
    };
    if (json) {
      if (cache.size > 300) cache.clear();
      cache.set(key, { at: Date.now(), value });
    }
    return value;
  });
