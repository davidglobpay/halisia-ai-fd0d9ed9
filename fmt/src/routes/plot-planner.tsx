import { Link, createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Crosshair, Eye, Minus, PersonStanding, Plus, RotateCcw, Ruler } from "lucide-react";
import { MapControlDock } from "@/components/halisia/map-controls/map-control-dock";
import { StreetViewPanel } from "@/components/halisia/land-passport/street-view-panel";
import type {
  ContextStyle,
  GroundMode,
  LocalBuilding,
  LocalInfra,
  PlotViewerApi,
} from "@/components/halisia/plot-planner/plot-viewer.internal";
import { ViewerGuide } from "@/components/halisia/viewer-guide";
import { getElevationSamples } from "@/lib/elevation.functions";
import { getNearbyBuildings } from "@/lib/site-buildings.functions";
import { datasetLabel } from "@/components/halisia/model-lab/site/site-terrain";
import {
  buildingHeightSummary,
  terrainFromSamples,
  terrainGridPoints,
  toLocalMetres,
} from "@/lib/site-context";
import { SectionHeading, Surface } from "@/components/halisia/ds";
import { PlotViewer } from "@/components/halisia/plot-planner/plot-viewer";
import {
  SITE_STRUCTURES,
  readLastPassportLocation,
  siteModeSearch,
} from "@/components/halisia/model-lab/site/site-params";
import { InspirationPanel } from "@/components/halisia/model-lab/site/inspiration-panel";
import { clearInspiration } from "@/components/halisia/model-lab/site/design-style";
import {
  BUILDING_SPECS,
  BUILDING_TYPES,
  FEATURE_LABEL,
  NO_FEATURES,
  defaultBuildingOffset,
  featureAvailability,
  isBuildingType,
  planBuilding,
  type SiteFeatures,
} from "@/lib/building-types";
import { layoutFeatures, toWorld } from "@/lib/site-layout";
import type { DesignStyle } from "@/components/halisia/model-lab/site/design-style";
import { STRUCTURES, TYPOLOGIES } from "@/lib/cost-intel.functions";
import { structureName } from "@/lib/build-recommendation";
import {
  FT_TO_M,
  PLOT_SHAPES,
  edgeDistances,
  houseFootprint,
  isContainer,
  typologyName,
  type Placement,
} from "@/lib/plot-placement";

type PlotPlannerSearch = {
  lat?: string;
  lng?: string;
  typology?: string;
  structure?: string;
  plot?: string;
};

const str = (v: unknown) =>
  typeof v === "string" || typeof v === "number" ? String(v) : undefined;

export const Route = createFileRoute("/plot-planner")({
  head: () => ({
    meta: [
      { title: "Place a house on your plot — HALISIA" },
      {
        name: "description",
        content:
          "Schematic house massing to scale on satellite imagery of your plot. Drag and rotate it, and read the gaps to each boundary. Not a survey or a design.",
      },
      { property: "og:title", content: "Place a house on your plot — HALISIA" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): PlotPlannerSearch => ({
    lat: str(s.lat),
    lng: str(s.lng),
    typology: str(s.typology),
    structure: str(s.structure),
    plot: str(s.plot),
  }),
  component: PlotPlannerPage,
});

function parseCoord(lat?: string, lng?: string) {
  const a = lat != null ? Number(lat) : Number.NaN;
  const b = lng != null ? Number(lng) : Number.NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > 90 || Math.abs(b) > 180)
    return null;
  return { lat: a, lng: b };
}

function PlotPlannerPage() {
  const search = Route.useSearch();
  const fromUrl = useMemo(() => parseCoord(search.lat, search.lng), [search.lat, search.lng]);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(fromUrl);
  const [coordText, setCoordText] = useState("");
  // Which point the visitor asked to see in Street View; resets when the point moves.
  const [streetViewFor, setStreetViewFor] = useState<string | null>(null);
  useEffect(() => {
    if (fromUrl) setPoint(fromUrl);
    else setPoint((p) => p ?? readLastPassportLocation());
  }, [fromUrl]);

  const [typology, setTypology] = useState<string>(
    TYPOLOGIES.includes(search.typology as (typeof TYPOLOGIES)[number]) ||
      isBuildingType(search.typology ?? "")
      ? (search.typology as string)
      : "3br",
  );
  const [floorsBy, setFloorsBy] = useState<Record<string, number>>({});
  const [features, setFeatures] = useState<SiteFeatures>(NO_FEATURES);
  // Bumped by "Start again" so the inspiration panel forgets its pictures too.
  const [inspirationKey, setInspirationKey] = useState(0);
  const [structure, setStructure] = useState<string>(
    STRUCTURES.includes(search.structure as (typeof STRUCTURES)[number])
      ? (search.structure as string)
      : "masonry_stone",
  );
  const [plotKey, setPlotKey] = useState<string>(
    PLOT_SHAPES.some((p) => p.key === search.plot) ? (search.plot as string) : "50x100",
  );
  const [customFt, setCustomFt] = useState<{ w: string; d: string }>({ w: "", d: "" });
  const [target, setTarget] = useState<"house" | "plot">("house");
  const [house, setHouse] = useState<Placement>({ x: 0, z: 0, rotationDeg: 0 });
  const [plotPlacement, setPlotPlacement] = useState<Placement>({ x: 0, z: 0, rotationDeg: 0 });

  const preset = PLOT_SHAPES.find((p) => p.key === plotKey) ?? PLOT_SHAPES[0];
  const customW = Number(customFt.w);
  const customD = Number(customFt.d);
  const plot =
    plotKey === "custom" && customW > 0 && customD > 0
      ? { widthM: customW * FT_TO_M, depthM: customD * FT_TO_M }
      : { widthM: preset.widthM, depthM: preset.depthM };

  const [ground, setGround] = useState<GroundMode>("terrain");
  const [designStyle, setDesignStyle] = useState<DesignStyle | null>(null);
  const [overlays, setOverlays] = useState<string[]>([
    "buildings",
    "infrastructure",
    "plot",
    "streetview",
  ]);
  const [contextStyle, setContextStyle] = useState<ContextStyle>("real");
  const [measuring, setMeasuring] = useState(false);
  const [reliefScale, setReliefScale] = useState(1);
  const apiRef = useRef<PlotViewerApi | null>(null);
  const viewerBoxRef = useRef<HTMLDivElement | null>(null);

  // Terrain: a 10×10 elevation grid over 360 m (free public DEM; ~30–90 m data).
  const TERRAIN_SPAN_M = 360;
  const terrainQ = useQuery({
    queryKey: ["pp-terrain", point?.lat, point?.lng],
    enabled: !!point,
    staleTime: 60 * 60_000,
    retry: false,
    queryFn: async () => {
      const p = point as { lat: number; lng: number };
      const r = await getElevationSamples({
        data: { locations: terrainGridPoints(p.lat, p.lng, TERRAIN_SPAN_M) },
      });
      const label = datasetLabel(r.source);
      return {
        grid: terrainFromSamples(r.elevations, TERRAIN_SPAN_M),
        source: `${label.name}, ${label.resolution}`,
      };
    },
  });
  // Neighbouring buildings from OpenStreetMap.
  const buildingsQ = useQuery({
    queryKey: ["pp-buildings", point?.lat, point?.lng],
    enabled: !!point,
    staleTime: 30 * 60_000,
    retry: false,
    queryFn: () =>
      getNearbyBuildings({
        data: { lat: (point as { lat: number }).lat, lng: (point as { lng: number }).lng },
      }),
  });
  const localBuildings: LocalBuilding[] = useMemo(() => {
    if (!point || !buildingsQ.data) return [];
    return buildingsQ.data.buildings.map((b) => ({
      id: b.id,
      ring: b.ring.map((q) => toLocalMetres(q.lat, q.lng, point.lat, point.lng)),
      heightM: b.heightM,
      defaulted: b.heightSource === "default" || b.heightSource === "type",
    }));
  }, [buildingsQ.data, point]);
  const localInfra: LocalInfra[] = useMemo(() => {
    if (!point || !buildingsQ.data) return [];
    return (buildingsQ.data.infrastructure ?? []).map((l) => ({
      id: l.id,
      kind: l.kind,
      widthM: l.widthM,
      name: l.name,
      points: l.points.map((q) => toLocalMetres(q.lat, q.lng, point.lat, point.lng)),
    }));
  }, [buildingsQ.data, point]);
  const infraCounts = {
    roads: localInfra.filter((l) => l.kind !== "rail" && l.kind !== "power" && l.kind !== "path")
      .length,
    rail: localInfra.filter((l) => l.kind === "rail").length,
    power: localInfra.filter((l) => l.kind === "power").length,
  };
  const heightCounts = buildingHeightSummary(buildingsQ.data?.buildings ?? []);
  const terrain = terrainQ.data?.grid ?? null;

  const building = isBuildingType(typology)
    ? planBuilding(
        typology,
        floorsBy[typology] ?? BUILDING_SPECS[typology].floors.default,
        plot,
        features,
      )
    : null;
  const fp = building
    ? { lengthM: building.lengthM, widthM: building.widthM, floorAreaM2: building.gfaM2 }
    : houseFootprint(typology, structure);
  const gaps = edgeDistances(house, fp, plotPlacement, plot);
  const available = featureAvailability(typology, building?.floors ?? 1);
  // A courtyard in the garden: for houses, or when the building is too small to wrap one.
  const gardenCourt = features.courtyardOutdoor && (!building || building.courtInGarden);
  const layout = layoutFeatures(
    { plot, plotPlacement, house, footprint: fp },
    features,
    gardenCourt,
  );

  /** Put a building at its assumed front setback, centred across the plot. */
  const placeBuilding = (t: string) => {
    if (!isBuildingType(t)) return;
    const plan = planBuilding(t, floorsBy[t] ?? BUILDING_SPECS[t].floors.default, plot, features);
    const off = defaultBuildingOffset(t, plan, plot);
    const w = toWorld(plotPlacement, off.u, off.v);
    setHouse({
      x: Math.round(w.x * 10) / 10,
      z: Math.round(w.z * 10) / 10,
      rotationDeg: plotPlacement.rotationDeg,
    });
  };

  /** Clear everything back to a fresh start: type, plot, positions, features and design. */
  const startAgain = () => {
    if (
      !window.confirm(
        "Start again? This removes the building type, plot, positions, features and your saved design inspiration.",
      )
    )
      return;
    setTypology("3br");
    setStructure("masonry_stone");
    setPlotKey("50x100");
    setCustomFt({ w: "", d: "" });
    setFloorsBy({});
    setFeatures(NO_FEATURES);
    setHouse({ x: 0, z: 0, rotationDeg: 0 });
    setPlotPlacement({ x: 0, z: 0, rotationDeg: 0 });
    setTarget("house");
    clearInspiration();
    setDesignStyle(null);
    setInspirationKey((k) => k + 1);
  };

  // Keep a building at its setback when the plot size changes.
  useEffect(() => {
    if (isBuildingType(typology)) placeBuilding(typology);
    // Only on a new plot size; typology changes place it from the select.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plot.widthM, plot.depthM]);
  const selected = target === "house" ? house : plotPlacement;
  const setSelected = target === "house" ? setHouse : setPlotPlacement;

  const ft = (m: number) => `${(m / FT_TO_M).toFixed(0)} ft`;
  const gap = (m: number) =>
    m < 0 ? `crosses by ${Math.abs(m).toFixed(1)} m` : `${m.toFixed(1)} m (${ft(m)})`;

  return (
    <main className="mx-auto max-w-5xl px-4 pb-28 pt-6" data-testid="plot-planner-page">
      <SectionHeading
        as="h1"
        eyebrow="Plan on your plot"
        title="Place a house on your plot"
        description="Schematic massing to scale on satellite imagery. Drag the house or the plot outline, rotate them, and read the gap to each boundary."
      />

      {!point ? (
        <Surface elevation={1} className="mt-4 p-4">
          <p className="text-sm">
            Choose where the plot is: open a{" "}
            <Link to="/explore" className="underline">
              location on the map
            </Link>{" "}
            and come back, or type coordinates below.
          </p>
          <form
            className="mt-3 flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const [a, b] = coordText.split(/[,\s]+/);
              const c = parseCoord(a, b);
              if (c) setPoint(c);
            }}
          >
            <input
              className="min-h-11 flex-1 rounded-lg border border-white/15 bg-background px-3 text-sm"
              placeholder="-1.502157, 36.955288"
              value={coordText}
              onChange={(e) => setCoordText(e.target.value)}
              aria-label="Latitude, longitude"
            />
            <button
              type="submit"
              className="min-h-11 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground"
            >
              Use this point
            </button>
          </form>
        </Surface>
      ) : (
        <>
          <div className="mt-4 flex flex-wrap gap-3">
            <label className="text-xs">
              Building type
              <select
                className="ml-2 min-h-11 max-w-[15rem] rounded-lg border border-white/15 bg-background px-2"
                value={typology}
                onChange={(e) => {
                  const t = e.target.value;
                  setTypology(t);
                  if (isBuildingType(t)) placeBuilding(t);
                  else if (isBuildingType(typology)) setHouse({ ...plotPlacement });
                }}
                data-testid="pp-typology"
              >
                <optgroup label="Houses">
                  {TYPOLOGIES.map((t) => (
                    <option key={t} value={t}>
                      {typologyName(t)}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="Apartments, offices and mixed-use">
                  {BUILDING_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {BUILDING_SPECS[t].label}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            {building ? (
              <label className="text-xs">
                Floors
                <select
                  className="ml-2 min-h-11 rounded-lg border border-white/15 bg-background px-2"
                  value={building.floors}
                  onChange={(e) =>
                    setFloorsBy((f) => ({ ...f, [typology]: Number(e.target.value) }))
                  }
                  data-testid="pp-floors"
                >
                  {Array.from(
                    {
                      length:
                        BUILDING_SPECS[building.type].floors.max -
                        BUILDING_SPECS[building.type].floors.min +
                        1,
                    },
                    (_, i) => BUILDING_SPECS[building.type].floors.min + i,
                  ).map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? "1 floor" : `${n} floors`} (G{n > 1 ? ` + ${n - 1}` : ""})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="text-xs">
                Building system
                <select
                  className="ml-2 min-h-11 rounded-lg border border-white/15 bg-background px-2"
                  value={structure}
                  onChange={(e) => setStructure(e.target.value)}
                  data-testid="pp-structure"
                >
                  {STRUCTURES.map((s) => (
                    <option key={s} value={s}>
                      {structureName(s)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="text-xs">
              Plot
              <select
                className="ml-2 min-h-11 rounded-lg border border-white/15 bg-background px-2"
                value={plotKey}
                onChange={(e) => setPlotKey(e.target.value)}
                data-testid="pp-plot"
              >
                {PLOT_SHAPES.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">Custom size…</option>
              </select>
            </label>
            {plotKey === "custom" && (
              <span className="flex items-center gap-1 text-xs">
                <input
                  type="number"
                  min={1}
                  className="min-h-11 w-20 rounded-lg border border-white/15 bg-background px-2"
                  placeholder="width"
                  aria-label="Plot width in feet"
                  value={customFt.w}
                  onChange={(e) => setCustomFt((c) => ({ ...c, w: e.target.value }))}
                />
                ×
                <input
                  type="number"
                  min={1}
                  className="min-h-11 w-20 rounded-lg border border-white/15 bg-background px-2"
                  placeholder="depth"
                  aria-label="Plot depth in feet"
                  value={customFt.d}
                  onChange={(e) => setCustomFt((c) => ({ ...c, d: e.target.value }))}
                />
                ft
              </span>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-muted-foreground">Drag moves:</span>
            {(["house", "plot"] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={target === t}
                onClick={() => setTarget(t)}
                className={`min-h-11 rounded-full border px-4 ${target === t ? "border-primary bg-primary text-primary-foreground" : "border-white/15"}`}
              >
                {t === "house" ? "House" : "Plot outline"}
              </button>
            ))}
            <label className="ml-1 flex min-h-11 flex-1 items-center gap-2">
              Rotate {target === "house" ? "house" : "plot"}
              <input
                type="range"
                min={0}
                max={359}
                value={selected.rotationDeg}
                onChange={(e) => setSelected({ ...selected, rotationDeg: Number(e.target.value) })}
                className="min-w-[120px] flex-1"
                aria-label={`Rotate ${target}`}
              />
              <span className="w-10 font-mono">{selected.rotationDeg}°</span>
            </label>
            <button
              type="button"
              className="min-h-11 rounded-full border border-white/15 px-4"
              onClick={() => {
                setHouse({
                  x: plotPlacement.x,
                  z: plotPlacement.z,
                  rotationDeg: plotPlacement.rotationDeg,
                });
              }}
            >
              Centre house on plot
            </button>
          </div>

          <fieldset className="mt-3 text-xs" data-testid="pp-features">
            <legend className="font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              Features
            </legend>
            <div className="mt-1 flex flex-wrap gap-2">
              {(Object.keys(FEATURE_LABEL) as Array<keyof SiteFeatures>).map((k) => {
                const why = available[k];
                return (
                  <label
                    key={k}
                    className={`flex min-h-11 items-center gap-2 rounded-full border px-3 ${features[k] && !why ? "border-primary bg-primary/10" : "border-white/15"} ${why ? "opacity-60" : ""}`}
                    title={why ?? undefined}
                  >
                    <input
                      type="checkbox"
                      checked={features[k] && !why}
                      disabled={!!why}
                      onChange={(e) => setFeatures((f) => ({ ...f, [k]: e.target.checked }))}
                      data-testid={`pp-feature-${k}`}
                    />
                    {FEATURE_LABEL[k]}
                    {why && <span className="sr-only">({why})</span>}
                  </label>
                );
              })}
              <button
                type="button"
                onClick={startAgain}
                className="ml-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-white/15 px-4"
                data-testid="pp-start-again"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Start again
              </button>
            </div>
            {!building && (
              <p className="mt-1 text-muted-foreground">
                Elevator and indoor courtyard are for the apartment, office and mixed-use types.
              </p>
            )}
          </fieldset>

          <div
            ref={viewerBoxRef}
            className="relative isolate mt-3 h-[62svh] min-h-[360px] overflow-hidden rounded-2xl border border-border bg-card"
            data-testid="pp-viewer"
          >
            <MapControlDock
              testId="pp-dock"
              fullscreenTarget={viewerBoxRef}
              actions={[
                {
                  id: "zoom-in",
                  label: "Zoom in",
                  icon: Plus,
                  onClick: () => apiRef.current?.zoomIn(),
                },
                {
                  id: "zoom-out",
                  label: "Zoom out",
                  icon: Minus,
                  onClick: () => apiRef.current?.zoomOut(),
                },
                {
                  id: "reset",
                  label: "Back to the plot",
                  icon: Crosshair,
                  onClick: () => apiRef.current?.resetView(),
                },
                {
                  id: "top",
                  label: "Top-down view",
                  icon: Eye,
                  onClick: () => apiRef.current?.topView(),
                },
                {
                  id: "eye",
                  label: "Eye level from the road",
                  icon: PersonStanding,
                  onClick: () => apiRef.current?.eyeLevel(),
                },
                {
                  id: "measure",
                  label: measuring ? "Stop measuring" : "Tape measure",
                  icon: Ruler,
                  pressed: measuring,
                  onClick: () => setMeasuring((m) => !m),
                },
              ]}
              layers={[
                {
                  id: "ground",
                  title: "Ground",
                  kind: "single",
                  options: [
                    {
                      id: "terrain",
                      label: "Satellite on terrain",
                      hint: terrain
                        ? `Relief ${terrain.reliefM} m across the view`
                        : "Terrain not available here; shown flat",
                    },
                    { id: "flat", label: "Satellite, flat" },
                    { id: "plain", label: "Plain ground" },
                  ],
                  selected: [ground],
                  onChange: (v) => setGround((v[0] as GroundMode) ?? "terrain"),
                },
                {
                  id: "relief",
                  title: "Ground relief",
                  kind: "single",
                  options: [
                    { id: "1", label: "True heights", hint: "Use this for measuring" },
                    { id: "2", label: "Slopes ×2", hint: "Ground heights doubled to see the fall" },
                    { id: "3", label: "Slopes ×3", hint: "Ground heights tripled" },
                  ],
                  selected: [String(reliefScale)],
                  onChange: (v) => setReliefScale(Number(v[0] ?? 1) || 1),
                },
                {
                  id: "style",
                  title: "Surroundings look",
                  kind: "single",
                  options: [
                    {
                      id: "real",
                      label: "As photographed",
                      hint: "Plain blocks over the satellite photo",
                    },
                    {
                      id: "model",
                      label: "Model style",
                      hint: "The neighbourhood drawn in the same style as your design",
                    },
                  ],
                  selected: [contextStyle],
                  onChange: (v) => setContextStyle((v[0] as ContextStyle) ?? "real"),
                },
                {
                  id: "context",
                  title: "Show",
                  kind: "multi",
                  options: [
                    {
                      id: "buildings",
                      label: "Neighbouring buildings",
                      hint:
                        buildingsQ.data?.status === "unavailable"
                          ? "OpenStreetMap did not respond"
                          : `${heightCounts.total} within ${buildingsQ.data?.radiusM ?? 250} m`,
                    },
                    {
                      id: "infrastructure",
                      label: "Roads, rail and power lines",
                      hint:
                        buildingsQ.data?.status === "ok"
                          ? `${infraCounts.roads} roads, ${infraCounts.rail} rail, ${infraCounts.power} power lines`
                          : "From OpenStreetMap",
                    },
                    { id: "plot", label: "Plot outline" },
                    { id: "streetview", label: "Street View panel" },
                  ],
                  selected: overlays,
                  onChange: setOverlays,
                },
              ]}
              layerFootnote={
                <>
                  Imagery © Esri, Maxar, Earthstar Geographics. Buildings © OpenStreetMap
                  contributors. Terrain: {terrainQ.data?.source ?? "public elevation grid"}.
                </>
              }
            />
            <PlotViewer
              ground={ground}
              terrain={terrain}
              buildings={localBuildings}
              showBuildings={overlays.includes("buildings")}
              showPlot={overlays.includes("plot")}
              onApi={(api) => {
                apiRef.current = api;
              }}
              lat={point.lat}
              lng={point.lng}
              typology={typology}
              structure={structure}
              plot={plot}
              house={house}
              plotPlacement={plotPlacement}
              target={target}
              onHouseChange={setHouse}
              onPlotChange={setPlotPlacement}
              designStyle={designStyle}
              building={building}
              features={features}
              gardenCourt={gardenCourt}
              infrastructure={localInfra}
              showInfrastructure={overlays.includes("infrastructure")}
              contextStyle={contextStyle}
              measuring={measuring}
              reliefScale={reliefScale}
            />
            <ViewerGuide
              id="plot-planner"
              title="Moving around the 3D plot"
              steps={[
                ["Turn the view", "Drag with one finger (or the mouse) on empty ground."],
                ["Zoom", "Pinch, scroll, or use + and − on the right."],
                ["Slide the view", "Drag with two fingers (right-drag on a computer)."],
                [
                  "Move the house",
                  "Drag the house itself. Switch to “Plot outline” above to move the plot.",
                ],
                [
                  "See what is around",
                  "Tap a neighbouring building for its length, width, footprint and height. If you know its floors, set them with − and +.",
                ],
                [
                  "Tape measure",
                  "The ruler button: tap any two points (ground, roof, wall, house) for the straight distance, the distance across the ground and the height between them.",
                ],
                [
                  "See the slopes",
                  "Layers → Ground relief ×2 or ×3 exaggerates the ground so gentle slopes show. Measuring always uses true heights.",
                ],
                ["Eye level", "The person button stands you at the road, looking at the house."],
                ["Layers", "The layers button switches satellite, terrain and Model style."],
              ]}
            />
          </div>

          <Surface elevation={1} className="mt-3 p-4 text-xs" data-testid="pp-readout">
            {building ? (
              <BuildingReadout plan={building} plot={plot} />
            ) : (
              <p className="text-sm">
                <strong>{structureName(structure)}</strong>, {typologyName(typology)}: about{" "}
                {fp.floorAreaM2} m² floor area, {fp.lengthM.toFixed(1)} × {fp.widthM.toFixed(1)} m
                footprint
                {isContainer(structure) && "units" in fp && fp.units
                  ? ` (${fp.units.length} units)`
                  : ""}
                . Plot {plot.widthM.toFixed(1)} × {plot.depthM.toFixed(1)} m; the house covers{" "}
                {gaps.coveragePct}% of it.
              </p>
            )}
            <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
              <li>
                Front (orange edge): <span className="font-mono">{gap(gaps.front)}</span>
              </li>
              <li>
                Back: <span className="font-mono">{gap(gaps.back)}</span>
              </li>
              <li>
                Left: <span className="font-mono">{gap(gaps.left)}</span>
              </li>
              <li>
                Right: <span className="font-mono">{gap(gaps.right)}</span>
              </li>
            </ul>
            {!gaps.inside && (
              <p role="alert" className="mt-2 text-amber-glow">
                The {building ? "building" : "house"} crosses the plot outline. Move or rotate it,
                or choose a bigger plot.
              </p>
            )}
            {building?.warnings.length || layout.notes.length ? (
              <ul className="mt-2 list-disc space-y-1 pl-5" data-testid="pp-feature-notes">
                {building?.warnings.map((w) => (
                  <li key={w} className="text-amber-glow">
                    {w}
                  </li>
                ))}
                {building && features.elevator && building.lifts > 0 && (
                  <li>
                    Elevator: a lift core with about {building.lifts} lift
                    {building.lifts === 1 ? "" : "s"} and a stair, rising above the roof (rule of
                    thumb; a lift engineer sizes them).
                  </li>
                )}
                {building?.court && (
                  <li>
                    {building.court.roofed ? "Indoor courtyard (atrium)" : "Courtyard"}: about{" "}
                    {building.court.lengthM} × {building.court.widthM} m in the middle of the
                    building
                    {building.court.roofed ? ", under a glass roof" : ", open to the sky"}.
                  </li>
                )}
                {layout.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            ) : null}
            <ul className="mt-3 space-y-1 text-muted-foreground" data-testid="pp-context">
              <li>
                Terrain:{" "}
                {terrainQ.isLoading
                  ? "reading the ground…"
                  : terrain
                    ? `${terrainQ.data?.source}; ground at the point about ${terrain.centreElevationM} m above sea level, ${terrain.reliefM} m between the highest and lowest samples across about 360 m. A coarse grid, not a site survey.`
                    : "not available for this point, so the ground is shown flat."}
              </li>
              <li>
                Neighbouring buildings:{" "}
                {buildingsQ.isLoading
                  ? "loading…"
                  : buildingsQ.data?.status === "ok"
                    ? `${heightCounts.total} OpenStreetMap footprints within ${buildingsQ.data.radiusM} m; ${heightCounts.recorded} with a recorded height or floor count, ${heightCounts.defaulted} drawn at 3 m because none is recorded. Unmapped buildings are missing. Roads, rail and power lines: ${infraCounts.roads} roads, ${infraCounts.rail} railway lines and ${infraCounts.power} power lines mapped; road widths are typical for their class, not measured.`
                    : "OpenStreetMap could not be reached, so none are shown."}
              </li>
            </ul>
            <p className="mt-3 text-muted-foreground">
              Imagery: Esri World Imagery (Esri, Maxar, Earthstar Geographics); capture date and
              positional accuracy not supplied. The plot outline is drawn from the size you chose
              around the selected point, not from a survey or the land registry. Schematic massing,
              not an architectural design; non-container systems share one single-storey shape.
              Check your county's required building lines before relying on these gaps.
            </p>
            <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {!building && (
                <Link to="/build-cost" className="underline" data-testid="pp-cost-link">
                  See the cost of this house type
                </Link>
              )}
              {!building && (SITE_STRUCTURES as readonly string[]).includes(structure) && (
                <Link
                  to="/model-lab"
                  search={siteModeSearch(typology, structure, point, null, {
                    widthM: plot.widthM,
                    depthM: plot.depthM,
                    rotationDeg: plotPlacement.rotationDeg,
                    houseX: house.x - plotPlacement.x,
                    houseZ: house.z - plotPlacement.z,
                    houseRotationDeg: house.rotationDeg,
                  })}
                  className="underline"
                  data-testid="pp-walk-link"
                >
                  Walk through it in 3D, with foundation, rooms, site pack PDF and CAD drawings on
                  this plot
                </Link>
              )}
            </p>
          </Surface>

          <div className="mt-3">
            <InspirationPanel
              key={inspirationKey}
              value={designStyle}
              onApply={setDesignStyle}
              testId="pp-inspiration"
            />
          </div>

          {overlays.includes("streetview") && (
            <Surface elevation={1} className="mt-3 p-4" data-testid="pp-streetview">
              <h2 className="text-sm font-semibold">Street-level view near this point</h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Google Street View from the nearest public road, where Google has captured one. It
                may be some distance from the plot and is dated by Google, not by HALISIA.
              </p>
              {streetViewFor === `${point.lat},${point.lng}` ? (
                <div className="relative mt-3 h-[40svh] min-h-[260px] overflow-hidden rounded-2xl border border-border">
                  <StreetViewPanel lat={point.lat} lng={point.lng} className="absolute inset-0" />
                </div>
              ) : (
                // Street View starts only on a tap: Google's panorama code
                // threw on page load where Maps rejected the address, and each
                // load is billable beyond the free monthly allowance.
                <button
                  type="button"
                  onClick={() => setStreetViewFor(`${point.lat},${point.lng}`)}
                  className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-accent/50 px-4 text-sm font-semibold hover:bg-accent/10"
                  data-testid="pp-streetview-show"
                >
                  <Eye className="h-4 w-4 text-accent" aria-hidden="true" /> Show street photos
                </button>
              )}
            </Surface>
          )}
        </>
      )}
    </main>
  );
}

function BuildingReadout({
  plan,
  plot,
}: {
  plan: ReturnType<typeof planBuilding>;
  plot: { widthM: number; depthM: number };
}) {
  const spec = BUILDING_SPECS[plan.type];
  const n = (v: number) => v.toLocaleString("en-KE");
  return (
    <div data-testid="pp-building-readout">
      <p className="text-sm">
        <strong>{spec.label}</strong>, {plan.floors} floor{plan.floors === 1 ? "" : "s"}, about{" "}
        {plan.heightM} m tall. Footprint {plan.lengthM} × {plan.widthM} m on a{" "}
        {plot.widthM.toFixed(1)} × {plot.depthM.toFixed(1)} m plot.
      </p>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
        <div>
          <dt className="text-muted-foreground">Floor area, all floors</dt>
          <dd className="font-mono">{n(plan.gfaM2)} m²</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Ground covered</dt>
          <dd className="font-mono">{plan.coveragePct}%</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Plot ratio</dt>
          <dd className="font-mono">{plan.plotRatio}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {plan.homes > 0 && plan.lettableM2 > 0
              ? "Homes and shop space"
              : plan.homes > 0
                ? "Apartments"
                : "Lettable space"}
          </dt>
          <dd className="font-mono">
            {plan.homes > 0 ? `about ${plan.homes} of ~85 m²` : ""}
            {plan.homes > 0 && plan.lettableM2 > 0 ? " + " : ""}
            {plan.lettableM2 > 0 ? `${n(plan.lettableM2)} m²` : ""}
          </dd>
        </div>
      </dl>
      <p className="mt-2 text-muted-foreground">
        Planning rules of thumb: setbacks assumed at {spec.setback.front} m front,{" "}
        {spec.setback.side} m sides and {spec.setback.back} m back; 80% of floor area usable. The
        county&apos;s zoning sets the real building lines, ground coverage, plot ratio and height,
        and an architect and engineer design the building.
      </p>
    </div>
  );
}
