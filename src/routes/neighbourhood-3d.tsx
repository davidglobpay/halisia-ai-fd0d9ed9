import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { SectionHeading } from "@/components/halisia/ds";
import { KitButton } from "@/components/halisia/ds/button";
import { PinPicker } from "@/components/halisia/pin-picker";
import {
  OpenNeighbourhoodViewer,
  PhotorealNeighbourhoodViewer,
} from "@/components/halisia/neighbourhood-3d/viewers";
import { getNeighbourhood3d } from "@/lib/neighbourhood-3d.functions";
import {
  browserTileIo,
  loadTileFeatures,
  MAX_TILE_BUILDINGS,
  TILES_CREDIT,
} from "@/lib/vector-tiles";
import type { NeighbourhoodData } from "@/lib/neighbourhood-3d";
import {
  DEFAULT_NEIGHBOURHOOD_RADIUS_M,
  HEIGHT_BANDS,
  NEIGHBOURHOOD_DISCLAIMER,
  NEIGHBOURHOOD_PRESETS,
  NEIGHBOURHOOD_RADII_M,
  UNKNOWN_HEIGHT_COLOR,
  OPEN_DATA_CREDIT,
  PHOTOREAL_RULES,
  neighbourhoodStats,
  parseKenyaPoint,
  parseLatLngText,
  parseNeighbourhoodRadius,
} from "@/lib/neighbourhood-3d";
import { GOOGLE_MAP_TILES_BROWSER_KEY } from "@/config/public-browser-keys";

type View = "open" | "photoreal";
type Search = { lat?: number; lng?: number; r?: number; view?: View };

export const Route = createFileRoute("/neighbourhood-3d")({
  head: () => ({
    meta: [
      { title: "3D Neighbourhood — HALISIA.AI" },
      {
        name: "description",
        content:
          "See any Kenyan neighbourhood in 3D from open map data: fly over it, walk its streets, put it on a table in AR or walk it in VR.",
      },
      { property: "og:title", content: "3D Neighbourhood — HALISIA.AI" },
      {
        property: "og:description",
        content: "Any Kenyan neighbourhood in 3D, AR and VR, from open map data.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): Search => {
    const p = parseKenyaPoint(s.lat, s.lng);
    return {
      lat: p?.lat,
      lng: p?.lng,
      r: s.r === undefined ? undefined : parseNeighbourhoodRadius(s.r),
      view: s.view === "photoreal" ? "photoreal" : undefined,
    };
  },
  component: NeighbourhoodPage,
});

function photorealKey(): string {
  const env = (import.meta.env.VITE_GOOGLE_MAP_TILES_KEY as string | undefined)?.trim();
  return env || GOOGLE_MAP_TILES_BROWSER_KEY.trim();
}

/**
 * Buildings and roads for the view: OpenFreeMap vector tiles first (a CDN,
 * read straight from the browser), the public Overpass API as a fallback.
 */
async function loadNeighbourhood(
  lat: number,
  lng: number,
  radiusM: number,
): Promise<NeighbourhoodData> {
  try {
    const f = await loadTileFeatures(lat, lng, radiusM, browserTileIo);
    return {
      status: "ok",
      buildings: f.buildings,
      infrastructure: f.lines,
      radiusM,
      capped: f.buildings.length >= MAX_TILE_BUILDINGS,
      source: TILES_CREDIT,
      retrievedAt: new Date().toISOString(),
    };
  } catch {
    return getNeighbourhood3d({ data: { lat, lng, radiusM } });
  }
}

function NeighbourhoodPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/neighbourhood-3d" });
  const point =
    search.lat !== undefined && search.lng !== undefined
      ? { lat: search.lat, lng: search.lng }
      : null;
  const radiusM = search.r ?? DEFAULT_NEIGHBOURHOOD_RADIUS_M;
  const view: View = search.view ?? "open";
  const key = photorealKey();
  const [coordText, setCoordText] = useState("");
  const [coordError, setCoordError] = useState<string | null>(null);

  const go = (next: Partial<Search>) =>
    void navigate({ search: (prev) => ({ ...prev, ...next }), replace: false });

  const data = useQuery({
    queryKey: ["neighbourhood-3d", point?.lat, point?.lng, radiusM],
    enabled: !!point && view === "open",
    staleTime: 30 * 60_000,
    queryFn: () => loadNeighbourhood(point!.lat, point!.lng, radiusM),
  });
  const stats = data.data ? neighbourhoodStats(data.data.buildings) : null;

  return (
    <main className="mx-auto max-w-6xl px-4 pb-28 pt-6" data-testid="neighbourhood-3d-page">
      <SectionHeading
        as="h1"
        eyebrow="3D · AR · VR"
        title="See a neighbourhood in 3D"
        description="Pick a place in Kenya. HALISIA builds the streets and buildings around it in 3D from open map data, so you can fly over it, walk it, put it on a table in AR or walk it in a VR headset."
      />

      <section className="mt-5 grid gap-3 rounded-2xl border border-white/10 bg-black/20 p-4">
        <p className="text-sm font-semibold">1. Choose a place</p>
        <div className="flex flex-wrap gap-2">
          {NEIGHBOURHOOD_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => go({ lat: p.lat, lng: p.lng })}
              className={`rounded-full border px-3 py-1.5 text-xs ${
                point && Math.abs(point.lat - p.lat) < 1e-4 && Math.abs(point.lng - p.lng) < 1e-4
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-white/15 text-muted-foreground"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const p = parseLatLngText(coordText);
            if (!p) {
              setCoordError(
                "Type a point in Kenya as latitude, longitude, for example -1.2864, 36.8172.",
              );
              return;
            }
            setCoordError(null);
            go({ lat: p.lat, lng: p.lng });
          }}
        >
          <input
            value={coordText}
            onChange={(e) => setCoordText(e.target.value)}
            placeholder="Or type coordinates: -1.2864, 36.8172"
            aria-label="Coordinates"
            className="min-w-[16rem] flex-1 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm"
          />
          <KitButton size="sm" type="submit">
            Go
          </KitButton>
        </form>
        {coordError && <p className="text-xs text-amber-400">{coordError}</p>}
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">
            Or drop a pin on the map
          </summary>
          <div className="mt-2">
            <PinPicker
              lat={point?.lat ?? null}
              lng={point?.lng ?? null}
              onPick={(lat, lng) => go({ lat, lng })}
            />
          </div>
        </details>

        <p className="mt-2 text-sm font-semibold">2. How much to show</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Area around the point">
          {NEIGHBOURHOOD_RADII_M.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => go({ r })}
              aria-pressed={radiusM === r}
              className={`rounded-full border px-3 py-1.5 text-xs ${
                radiusM === r
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-white/15 text-muted-foreground"
              }`}
            >
              {r} m around it
            </button>
          ))}
        </div>

        <p className="mt-2 text-sm font-semibold">3. Which view</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Which 3D view">
          <button
            type="button"
            onClick={() => go({ view: undefined })}
            aria-pressed={view === "open"}
            className={`rounded-full border px-3 py-1.5 text-xs ${
              view === "open"
                ? "border-accent bg-accent/15 text-accent"
                : "border-white/15 text-muted-foreground"
            }`}
          >
            Open map 3D (works in AR and VR)
          </button>
          <button
            type="button"
            onClick={() => go({ view: "photoreal" })}
            aria-pressed={view === "photoreal"}
            className={`rounded-full border px-3 py-1.5 text-xs ${
              view === "photoreal"
                ? "border-accent bg-accent/15 text-accent"
                : "border-white/15 text-muted-foreground"
            }`}
          >
            Google photoreal (look only)
          </button>
        </div>
      </section>

      <section className="mt-5">
        {!point && (
          <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-muted-foreground">
            Choose a place above to build its 3D neighbourhood.
          </div>
        )}

        {point && view === "open" && (
          <>
            {data.isLoading && (
              <div className="flex h-[40vh] items-center justify-center rounded-2xl border border-white/10 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-accent" /> Fetching buildings and
                roads…
              </div>
            )}
            {data.isError && (
              <p className="text-sm text-amber-400">
                The map data could not be fetched. Please try again in a minute.
              </p>
            )}
            {data.data && data.data.status === "unavailable" && (
              <p className="text-sm text-amber-400">
                The OpenStreetMap service is busy right now. Please try again in a minute.
              </p>
            )}
            {data.data && data.data.status === "ok" && (
              <div className="grid gap-4 lg:grid-cols-[1fr_17rem]">
                <OpenNeighbourhoodViewer
                  key={`${point.lat},${point.lng},${radiusM}`}
                  lat={point.lat}
                  lng={point.lng}
                  radiusM={radiusM}
                  data={data.data}
                />
                <aside className="grid content-start gap-3 rounded-2xl border border-white/10 bg-black/20 p-4 text-sm">
                  <p className="font-semibold">What you are seeing</p>
                  {stats && (
                    <>
                      <p>
                        <strong>{stats.total.toLocaleString()}</strong> buildings mapped within{" "}
                        {radiusM} m
                        {data.data.capped ? " (only part of the area could be shown)" : ""}.
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {stats.recorded.toLocaleString()} have a mapped height or floor count and
                        are coloured by height. The other {stats.estimated.toLocaleString()} have no
                        mapped height, so they are drawn low in a pale colour.
                        {stats.tallestM !== null
                          ? ` Tallest mapped: about ${Math.round(stats.tallestM)} m.`
                          : ""}
                      </p>
                      <ul className="grid gap-1.5">
                        {HEIGHT_BANDS.map((b, i) => (
                          <li key={b.label} className="flex items-center gap-2 text-xs">
                            <span
                              className="inline-block h-3 w-3 rounded-sm"
                              style={{ background: `#${b.color.toString(16).padStart(6, "0")}` }}
                            />
                            <span className="flex-1">{b.label}</span>
                            <span className="tabular-nums text-muted-foreground">
                              {stats.bands[i].toLocaleString()}
                            </span>
                          </li>
                        ))}
                        <li className="flex items-center gap-2 text-xs">
                          <span
                            className="inline-block h-3 w-3 rounded-sm"
                            style={{
                              background: `#${UNKNOWN_HEIGHT_COLOR.toString(16).padStart(6, "0")}`,
                            }}
                          />
                          <span className="flex-1">Height not mapped</span>
                          <span className="tabular-nums text-muted-foreground">
                            {stats.estimated.toLocaleString()}
                          </span>
                        </li>
                      </ul>
                      {stats.total === 0 && (
                        <p className="text-xs text-amber-400">
                          No buildings are mapped here yet in OpenStreetMap, so only the land is
                          shown.
                        </p>
                      )}
                    </>
                  )}
                  <p className="text-xs text-muted-foreground">
                    The green beam marks the point you chose. It is not a plot boundary.
                  </p>
                </aside>
              </div>
            )}
            <p className="mt-3 text-xs text-muted-foreground">{NEIGHBOURHOOD_DISCLAIMER}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">{OPEN_DATA_CREDIT}</p>
          </>
        )}

        {point && view === "photoreal" && (
          <>
            {key ? (
              <PhotorealNeighbourhoodViewer
                lat={point.lat}
                lng={point.lng}
                radiusM={radiusM}
                apiKey={key}
              />
            ) : (
              <div className="rounded-2xl border border-white/10 bg-black/20 p-6 text-sm">
                <p className="font-semibold">Google's photoreal view is not switched on yet.</p>
                <p className="mt-2 text-muted-foreground">
                  It needs HALISIA's own Google Maps Platform key with the Map Tiles API enabled.
                  Until then, the open map 3D view works everywhere, including AR and VR.
                </p>
                <KitButton size="sm" className="mt-3" onClick={() => go({ view: undefined })}>
                  Use the open map 3D view
                </KitButton>
              </div>
            )}
            <p className="mt-3 text-xs text-muted-foreground">{PHOTOREAL_RULES}</p>
          </>
        )}
      </section>
    </main>
  );
}
