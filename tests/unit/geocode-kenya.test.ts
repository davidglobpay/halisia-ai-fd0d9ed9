import { describe, expect, it } from "vitest";
import { OSM_GEOCODE_SOURCE, parsePhoton } from "@/lib/geocode-kenya";
import { dropEmptySearch } from "@/lib/search-cleanup";

describe("OpenStreetMap place search fallback", () => {
  it("keeps only Kenyan results and labels them as approximate OpenStreetMap matches", () => {
    const res = parsePhoton(
      {
        features: [
          {
            geometry: { coordinates: [32.58, 0.31] },
            properties: { name: "Kampala", countrycode: "UG", osm_key: "place", osm_value: "city" },
          },
          {
            geometry: { coordinates: [34.7617, -0.1022] },
            properties: {
              name: "Kisumu",
              countrycode: "KE",
              county: "Kisumu",
              state: "Kisumu",
              osm_key: "place",
              osm_value: "city",
            },
          },
        ],
      },
      "Kisumu",
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.lat).toBeCloseTo(-0.1022);
    expect(res.lng).toBeCloseTo(34.7617);
    expect(res.address).toBe("Kisumu, Kenya");
    expect(res.locationType).toBe("APPROXIMATE");
    expect(res.types).toContain("locality");
    expect(res.radiusM).toBe(6000);
    expect(res.source).toBe(OSM_GEOCODE_SOURCE);
    expect(res.candidates).toBe(1);
  });

  it("uses the place's extent for the radius and reports no match outside Kenya", () => {
    const res = parsePhoton(
      {
        features: [
          {
            geometry: { coordinates: [36.81, -1.27] },
            properties: {
              name: "Westlands",
              countrycode: "KE",
              city: "Nairobi",
              osm_value: "suburb",
              extent: [36.79, -1.25, 36.83, -1.29],
            },
          },
        ],
      },
      "Westlands",
    );
    expect(res.ok && res.radiusM).toBeGreaterThan(2000);
    expect(res.ok && res.address).toBe("Westlands, Nairobi, Kenya");
    expect(parsePhoton({ features: [] }, "x")).toEqual({ ok: false, reason: "no_match" });
  });
});

describe("dropEmptySearch", () => {
  it("removes empty strings and NaN, keeps real values", () => {
    const out = dropEmptySearch({
      search: { lat: NaN, lng: 36.8, ref: "", label: "Plot", n: 0 },
      next: (s) => s,
    });
    expect(out).toEqual({ lng: 36.8, label: "Plot", n: 0 });
  });
});

describe("reverse place lookup fallback", () => {
  it("names the nearest Kenyan place", async () => {
    const { parsePhotonReverse } = await import("@/lib/geocode-kenya");
    expect(
      parsePhotonReverse({
        features: [
          {
            geometry: { coordinates: [36.8219, -1.2864] },
            properties: {
              name: "Kenyatta Avenue",
              countrycode: "KE",
              city: "Nairobi",
              osm_key: "highway",
            },
          },
        ],
      }),
    ).toEqual({ ok: true, address: "Kenyatta Avenue, Nairobi, Kenya" });
    expect(parsePhotonReverse({ features: [] })).toEqual({ ok: false });
  });
});
