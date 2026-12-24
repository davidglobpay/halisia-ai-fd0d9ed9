import countiesData from "@/data/kenya-counties.json";

/*
 * County polygons, kept out of `location-validation` so a page that needs only
 * labels and checks does not download 108 KB of borders.
 */

type Ring = number[][];
type Feat = {
  properties: { code: number; name: string; lat: number; lng: number };
  geometry:
    | { type: "Polygon"; coordinates: Ring[] }
    | { type: "MultiPolygon"; coordinates: Ring[][] };
};
const FEATURES = (countiesData as unknown as { features: Feat[] }).features;

// Names come from the borders here, not from `kenya-county-list.json`. That list
// is for the home page alone: shared with this file, the bundler joins the two
// and the home page downloads the borders with it.
const COUNTIES = FEATURES.map((f) => f.properties);

function inRing(lng: number, lat: number, ring: Ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function countyForPoint(lat: number, lng: number): { code: number; name: string } | null {
  for (const f of FEATURES) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const p of polys) {
      if (p[0] && inRing(lng, lat, p[0]) && !p.slice(1).some((h) => inRing(lng, lat, h))) {
        return { code: f.properties.code, name: f.properties.name };
      }
    }
  }
  return null;
}

export function countyByName(
  name: string | null | undefined,
): { code: number; name: string } | null {
  if (!name) return null;
  const n = name.toLowerCase().replace(/county|city|\W/g, "");
  if (!n) return null;
  const f = COUNTIES.find((x) => x.name.toLowerCase().replace(/\W/g, "") === n);
  return f ? { code: f.code, name: f.name } : null;
}
