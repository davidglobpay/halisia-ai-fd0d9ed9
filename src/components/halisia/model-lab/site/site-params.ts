/**
 * Site-mode URL parsing and the "last Passport location" hand-off.
 * Pure helpers (storage access is guarded) — safe for SSR and unit tests.
 */
export const SITE_STRUCTURES = ["container_20ft", "container_40ft", "masonry_stone"] as const;
export type SiteStructure = (typeof SITE_STRUCTURES)[number];

export type SiteParams = {
  lat: number | null;
  lng: number | null;
  typology: string;
  structure: SiteStructure;
  floorAreaM2: number | null;
  /** The plot from Plot Planner, when the house was opened from there. */
  plot: PlotOnSite | null;
};

/**
 * The plot the house was placed on in Plot Planner: its chosen size, turn,
 * and where the house sits on it. Not a survey or registry boundary.
 * Metres, x east and z south; degrees.
 */
export type PlotOnSite = {
  widthM: number;
  depthM: number;
  rotationDeg: number;
  houseX: number;
  houseZ: number;
  houseRotationDeg: number;
};

/** Parse the plot fields; null unless the size is present and sensible. */
export function parsePlot(search: Record<string, unknown>): PlotOnSite | null {
  const w = num(search.pw);
  const d = num(search.pd);
  if (w === null || d === null || w < 3 || d < 3 || w > 1000 || d > 1000) return null;
  const turnOf = (v: unknown) => {
    const n = num(v) ?? 0;
    return Math.abs(n) <= 360 ? n : 0;
  };
  const off = (v: unknown) => {
    const n = num(v) ?? 0;
    return Math.abs(n) <= 1000 ? n : 0;
  };
  return {
    widthM: w,
    depthM: d,
    rotationDeg: turnOf(search.pr),
    houseX: off(search.hx),
    houseZ: off(search.hz),
    houseRotationDeg: turnOf(search.hr),
  };
}

const TYPOLOGY_RE = /^(bedsitter|[1-6]br)$/;

/** Parse `type=<typology>_<structure>`; null when unsupported. */
export function parseSiteType(
  type: unknown,
): { typology: string; structure: SiteStructure } | null {
  if (typeof type !== "string") return null;
  const i = type.indexOf("_");
  if (i <= 0) return null;
  const typology = type.slice(0, i);
  const structure = type.slice(i + 1);
  if (!TYPOLOGY_RE.test(typology)) return null;
  if (!(SITE_STRUCTURES as readonly string[]).includes(structure)) return null;
  return { typology, structure: structure as SiteStructure };
}

function num(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse site-mode search params. Returns null when `type` is absent or not a
 * supported schematic. Out-of-range or partial coordinates yield null lat/lng
 * (flat ground), never a guessed position.
 */
export function parseSiteParams(search: Record<string, unknown>): SiteParams | null {
  const t = parseSiteType(search.type);
  if (!t) return null;
  let lat = num(search.lat);
  let lng = num(search.lng);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    lat = null;
    lng = null;
  }
  const area = num(search.area);
  return {
    ...t,
    lat,
    lng,
    floorAreaM2: area !== null && area >= 10 && area <= 2000 ? area : null,
    plot: parsePlot(search),
  };
}

export const LAST_PASSPORT_KEY = "halisia:last-passport-location";

export function saveLastPassportLocation(lat: number, lng: number) {
  try {
    window.localStorage.setItem(LAST_PASSPORT_KEY, JSON.stringify({ lat, lng }));
  } catch {
    /* storage unavailable — hand-off is optional */
  }
}

export function readLastPassportLocation(): { lat: number; lng: number } | null {
  try {
    const raw = window.localStorage.getItem(LAST_PASSPORT_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { lat?: unknown; lng?: unknown };
    const lat = num(v.lat);
    const lng = num(v.lng);
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    return { lat, lng };
  } catch {
    return null;
  }
}

export type SiteModeSearch = {
  type: string;
  lat?: string;
  lng?: string;
  area?: string;
  pw?: string;
  pd?: string;
  pr?: string;
  hx?: string;
  hz?: string;
  hr?: string;
};

/** Build the /model-lab site-mode search object. */
export function siteModeSearch(
  typology: string,
  structure: string,
  loc: { lat: number; lng: number } | null,
  floorAreaM2?: number | null,
  plot?: PlotOnSite | null,
): SiteModeSearch {
  const out: SiteModeSearch = { type: `${typology}_${structure}` };
  if (loc) {
    out.lat = loc.lat.toFixed(6);
    out.lng = loc.lng.toFixed(6);
  }
  if (floorAreaM2) out.area = String(Math.round(floorAreaM2));
  if (plot) {
    const r2 = (v: number) => String(Math.round(v * 100) / 100);
    out.pw = r2(plot.widthM);
    out.pd = r2(plot.depthM);
    out.pr = r2(plot.rotationDeg);
    out.hx = r2(plot.houseX);
    out.hz = r2(plot.houseZ);
    out.hr = r2(plot.houseRotationDeg);
  }
  return out;
}
