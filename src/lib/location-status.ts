/*
 * How sure we are of a location, in words. Kept free of county borders so the
 * home page can use it without downloading them.
 */

export type LocationStatus =
  | "verified_geometry"
  | "verified_coordinate"
  | "approximate"
  | "administrative"
  | "user_provided"
  | "ai_inferred";

export const STATUS_META: Record<LocationStatus, { label: string; short: string; exact: boolean }> =
  {
    verified_geometry: { label: "Verified parcel geometry", short: "Parcel geometry", exact: true },
    verified_coordinate: { label: "Verified coordinate", short: "Verified point", exact: true },
    approximate: { label: "Approximate / geocoded location", short: "Approximate", exact: false },
    administrative: { label: "Search / administrative area", short: "Area only", exact: false },
    user_provided: { label: "User-provided location", short: "User pin", exact: false },
    ai_inferred: { label: "AI-inferred location", short: "AI-inferred", exact: false },
  };

/** Classify a Google geocode hit. Area-level hits never pass as a point. */
export function classifyGeocode(types: string[] = []): LocationStatus {
  const area = [
    "country",
    "administrative_area_level_1",
    "administrative_area_level_2",
    "locality",
    "sublocality",
    "political",
    "colloquial_area",
  ];
  if (types.length && types.every((t) => area.includes(t) || t.startsWith("sublocality")))
    return "administrative";
  return "approximate";
}
