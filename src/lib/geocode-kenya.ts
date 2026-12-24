/**
 * Place search for Kenya that works for every visitor.
 *
 * Signed-in visitors use the Google geocoder (server function, needs an
 * account). When that is not available — most often because the visitor is
 * not signed in — the search falls back to Photon, a free OpenStreetMap
 * geocoder, restricted to Kenya. The result keeps the same shape, says which
 * source answered, and is always treated as approximate.
 */
import { geocodeAddress } from "./geocode.functions";
import { reverseGeocode } from "./reverse-geocode.functions";
import { looksLikeParcelIdentifier } from "./parcel-identifier";

type GoogleResult = Awaited<ReturnType<typeof geocodeAddress>>;
export type KenyaGeocodeResult =
  | (Extract<GoogleResult, { ok: true }> & { source: string })
  | Extract<GoogleResult, { ok: false }>;

export const GOOGLE_GEOCODE_SOURCE = "Google Geocoding";
export const OSM_GEOCODE_SOURCE = "OpenStreetMap (Photon)";

/** Kenya's bounding box: west, south, east, north. */
const KENYA_BBOX = "33.9,-4.8,41.95,5.1";

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    countrycode?: string;
    state?: string;
    county?: string;
    city?: string;
    district?: string;
    street?: string;
    type?: string;
    osm_key?: string;
    osm_value?: string;
    extent?: [number, number, number, number];
  };
};

/** Maps an OpenStreetMap place type onto the Google-style types the app reads. */
function typesFor(p: NonNullable<PhotonFeature["properties"]>): string[] {
  const v = p.osm_value ?? p.type ?? "";
  if (["state", "county", "region"].includes(v) || p.type === "state")
    return ["administrative_area_level_1", "political"];
  if (["city", "town", "village", "municipality"].includes(v) || p.type === "city")
    return ["locality", "political"];
  if (["suburb", "neighbourhood", "quarter", "hamlet", "locality", "district"].includes(v))
    return ["sublocality", "political"];
  if (p.osm_key === "highway") return ["route"];
  return ["establishment"];
}

/** Half the diagonal of the place's extent, in metres; a default by type otherwise. */
function radiusFor(p: NonNullable<PhotonFeature["properties"]>, lat: number): number {
  const e = p.extent;
  if (e && e.length === 4) {
    const [w, n, east, s] = e;
    const dy = Math.abs(n - s) * 111_320;
    const dx = Math.abs(east - w) * 111_320 * Math.cos((lat * Math.PI) / 180);
    const r = Math.round(Math.sqrt(dx * dx + dy * dy) / 2);
    if (r > 0) return r;
  }
  const v = p.osm_value ?? "";
  if (v === "city") return 6000;
  if (v === "town") return 3000;
  if (v === "village" || v === "suburb") return 1500;
  return 500;
}

export function parsePhoton(json: unknown, query: string): KenyaGeocodeResult {
  const features = ((json as { features?: PhotonFeature[] })?.features ?? []).filter(
    (f) =>
      f.properties?.countrycode?.toUpperCase() === "KE" &&
      Array.isArray(f.geometry?.coordinates) &&
      Number.isFinite(f.geometry!.coordinates![0]) &&
      Number.isFinite(f.geometry!.coordinates![1]),
  );
  const top = features[0];
  if (!top?.properties || !top.geometry?.coordinates) return { ok: false, reason: "no_match" };
  const [lng, lat] = top.geometry.coordinates;
  const p = top.properties;
  const parts = [p.name ?? query, p.city !== p.name ? p.city : undefined, p.county, p.state]
    .filter((x): x is string => !!x && x.trim().length > 0)
    .filter((x, i, arr) => arr.indexOf(x) === i);
  return {
    ok: true,
    address: `${parts.join(", ")}, Kenya`,
    lat,
    lng,
    placeId: `osm:${p.osm_key ?? "place"}:${p.osm_value ?? ""}:${lat.toFixed(5)},${lng.toFixed(5)}`,
    locationType: "APPROXIMATE",
    types: typesFor(p),
    radiusM: radiusFor(p, lat),
    partialMatch: false,
    candidates: features.length,
    source: OSM_GEOCODE_SOURCE,
  };
}

async function photonSearch(query: string): Promise<KenyaGeocodeResult> {
  const url =
    `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}` +
    `&limit=5&lang=en&bbox=${KENYA_BBOX}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const r = await fetch(url, { signal: controller.signal });
    if (!r.ok) throw new Error(`Place search unavailable [${r.status}]`);
    return parsePhoton(await r.json(), query);
  } finally {
    clearTimeout(timer);
  }
}

export async function geocodeKenya(query: string): Promise<KenyaGeocodeResult> {
  const q = query.trim().slice(0, 200);
  if (!q) return { ok: false, reason: "no_match" };
  if (looksLikeParcelIdentifier(q)) return { ok: false, reason: "parcel_identifier" };
  try {
    const res = await geocodeAddress({ data: { query: q } });
    return res.ok ? { ...res, source: GOOGLE_GEOCODE_SOURCE } : res;
  } catch (err) {
    // Not signed in, or the Google geocoder is not configured: use OpenStreetMap.
    if (typeof window === "undefined") throw err;
    try {
      return await photonSearch(q);
    } catch {
      throw err;
    }
  }
}

/** The nearest named place for a point, from OpenStreetMap (Photon), in Kenya only. */
export function parsePhotonReverse(json: unknown): { ok: true; address: string } | { ok: false } {
  const res = parsePhoton(json, "");
  if (!res.ok) return { ok: false };
  return { ok: true, address: res.address };
}

/**
 * Address for a point: the Google reverse geocoder for signed-in visitors,
 * otherwise the nearest OpenStreetMap place. Callers keep showing the
 * coordinates when neither answers.
 */
export async function reverseGeocodeKenya(
  lat: number,
  lng: number,
): Promise<{ ok: true; address: string; source: string } | { ok: false }> {
  try {
    const res = await reverseGeocode({ data: { lat, lng } });
    return res.ok
      ? { ok: true, address: res.address, source: GOOGLE_GEOCODE_SOURCE }
      : { ok: false };
  } catch {
    if (typeof window === "undefined") return { ok: false };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const r = await fetch(
        `https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}&limit=1&lang=en`,
        { signal: controller.signal },
      );
      if (!r.ok) return { ok: false };
      const out = parsePhotonReverse(await r.json());
      return out.ok ? { ...out, source: OSM_GEOCODE_SOURCE } : out;
    } catch {
      return { ok: false };
    } finally {
      clearTimeout(timer);
    }
  }
}
