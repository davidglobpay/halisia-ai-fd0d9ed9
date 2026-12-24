import type { Page } from "@playwright/test";

/**
 * Synthetic parcel records for the /spatial specs.
 *
 * Since 27 Sep 2026 (migration 20260927174523) parcels are readable only by
 * their owner, administrators and verified surveyors, so a signed-out browser
 * correctly receives an empty list. These specs test the studio itself, which
 * needs a parcel to draw; `spatial-access.spec.ts` covers the empty state.
 *
 * Coordinates are plausible points in Kenya, not surveyed land.
 */
const D = 0.0005;

function parcel(id: string, code: string, county: string, lat: number, lng: number) {
  const ring = [
    [lng, lat],
    [lng + D, lat],
    [lng + D, lat + D],
    [lng, lat + D],
  ];
  return {
    id,
    title_deed_no: `TEST/${code}`,
    parcel_code: code,
    county,
    centroid_lat: lat + D / 2,
    centroid_lng: lng + D / 2,
    geometry: { type: "Polygon", coordinates: [[...ring, ring[0]]] },
    area_sqm: 3_090,
    elevation_masl: 1_650,
    status: "pending",
    zoning_type: "residential",
    max_building_height_m: 15,
    road_setback_m: 6,
    riparian_setback_m: 0,
    parcel_beacons: ring.map(([bLng, bLat], i) => ({
      id: `${id.slice(0, -1)}${i}`,
      beacon_code: `T${i + 1}`,
      lat: bLat,
      lng: bLng,
      elevation_m: 1_650,
      ordinal: i,
    })),
  };
}

const PARCELS = [
  parcel("33333333-3333-4333-8333-333333333330", "TEST-PLOT-0001", "Aa Test County", -1.31, 36.8),
  parcel("44444444-4444-4444-8444-444444444440", "TEST-PLOT-0002", "Bb Test County", -1.45, 36.95),
  parcel("66666666-6666-4666-8666-666666666660", "TEST-PLOT-0003", "Cc Test County", -1.52, 37.05),
];

/** Answer the studio's three table reads; nothing reaches the live database. */
export async function stubSpatialRecords(page: Page) {
  const tables: Record<string, unknown[]> = {
    parcels: PARCELS,
    architectural_prototypes: [
      {
        id: "55555555-5555-4555-8555-555555555555",
        title: "Test massing",
        category: "residential",
        footprint_sqm: 120,
        height_m: 6,
        floors: 2,
        estimated_cost_kes: null,
        gltf_url: null,
        usdz_url: null,
      },
    ],
    properties: [],
  };
  for (const [table, rows] of Object.entries(tables)) {
    await page.route(`**/rest/v1/${table}?*`, (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "access-control-allow-origin": "*" },
        body: JSON.stringify(rows),
      }),
    );
  }
}
