import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

import { getElevationSamples } from "@/lib/elevation.functions";
import { BUILDINGS_RADIUS_M, getNearbyBuildings } from "@/lib/site-buildings.functions";
import {
  browserTileFetcher,
  CONTEXT_CREDIT,
  CONTEXT_SPAN_M,
  groundAtFactory,
  loadContextTerrain,
  type ContextTerrain,
} from "./context-terrain";
import { toLocalMetres, type InfraLine, type NearbyBuilding } from "@/lib/site-context";
import { getBuildCost } from "@/lib/cost-intel.functions";
import { DEFAULT_BUILD_SELECTION, comparisonTotalText, kes } from "@/lib/cost-intel";
import { countyForPoint } from "@/lib/location-validation";
import { KENYA_COUNTY_FACTS } from "@/lib/kenya-county-facts";
import { imageryTiles, metresPerPixel, typologyName } from "@/lib/plot-placement";
import { loadTileImage } from "@/lib/esri-tiles";
import { hasMapDetail } from "@/lib/map-image-quality";
import { deliverBlob } from "@/lib/pdf-delivery";
import { downloadSitePackPdf, type SitePackView } from "@/lib/pdf-site-pack";
import { KitButton } from "@/components/halisia/ds/button";
import { disposeSubtree } from "../disposal";
import { QUICK_LOOK_UNAVAILABLE_MESSAGE, labPlatformFromUA, type LabPlatform } from "../device";
import { planFoundation, type FoundationPlan } from "./foundation";
import { SCHEMATIC_LABEL, structureLabel } from "./house-spec";
import { buildFoundation, buildSiteHouse, scaleFigure, type SiteHouse } from "./site-house";
import { describeStyle, loadInspiration, type DesignStyle } from "./design-style";
import { InspirationPanel } from "./inspiration-panel";
import { buildNeighbourGroup, localNeighbours } from "./site-neighbours";
import {
  buildInfrastructure,
  buildNeighbours as buildModelNeighbours,
  type ContextStyle,
  type LocalInfra,
} from "@/components/halisia/plot-planner/context-layers";
import { ViewerGuide } from "@/components/halisia/viewer-guide";
import { REAL_FURNITURE_CREDITS, preloadRealFurniture, upgradeFurniture } from "./real-furniture";
// The effects and sky loader download after the first frame, so the view opens fast.
import type { Finisher } from "./render-quality";
const loadQuality = () => import("./render-quality");
import type { SiteParams } from "./site-params";
import {
  SITE_SPAN_M,
  heightAt,
  loadSiteTerrain,
  siteDisclaimer,
  type SiteTerrain,
} from "./site-terrain";
import { eatInstant, solarPosition, sunDirection } from "./solar";
import { tourLength, tourPose, type TourSite } from "./film-tour";
import { SimulationPanel, type FilmJob } from "./simulation-panel";
import { recordCanvas, renderFilm, type FilmPreset } from "./sim-export";
import { bytesToBase64, interactive3dHtml } from "@/lib/interactive-3d";
import { canGzip, gzipBytes, withJpegTextures } from "@/lib/compress";
import { DEFAULT_LIGHTING, LightingRig, type LightingState } from "./lighting-rig";
import { LightingPanel } from "./lighting-panel";
import { MaterialStudio } from "./material-studio";
import { PhotorealPanel, type PhotorealJob } from "./photoreal-panel";
import { renderPhotoreal, type PhotorealQuality, type PhotorealSize } from "./photoreal";
import {
  LANDING_TOP_M,
  buildEntryStair,
  feetOnEntry,
  planStair,
  walkStart,
  type Entry,
  type StairPlan,
} from "./entry-stair";
import { scaleLabel, startXr, xrSupport, type XrStage, type XrStatus } from "@/lib/xr-stage";

const EYE_M = 1.6;
const BODY_M = 1.75;
const RADIUS_M = 0.25;
const WALK_SPEED = 1.6; // m/s
const IMAGERY_ZOOM = 19;
/** Footings go this far below the lowest ground so nothing floats. */
const EMBED_M = 0.4;
/** Daylight from the environment: the studio fallback, then the real sky. */
const ENV_DAY_STUDIO = 0.45;
const ENV_DAY_SKY = 0.5;
/** Frame-time watch: average over this window, slower than this is "slow" (~22 fps). */
const GOVERNOR_WINDOW_MS = 3000;
const SLOW_FRAME_MS = 45;

type Engine = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  sky: Sky;
  /** Positioned at finished-floor height; holds the house and its footings. */
  root: THREE.Group;
  built: SiteHouse | null;
  plan: FoundationPlan | null;
  /** Ground fall under the footprint, metres (null when no terrain was read). */
  dropM: number | null;
  floorY: number;
  /** Front door step and, on sloping ground, the stair down from it. */
  stair: { entry: Entry; plan: StairPlan | null } | null;
  colliders: THREE.Box3[];
  ground: THREE.Group | null;
  /** Neighbouring buildings from OpenStreetMap, on the terrain. */
  neighbours: THREE.Group | null;
  /** Roads, railways and power lines around the site. */
  infra: THREE.Group | null;
  /** The surrounding 1.6 km of real terrain, when it loaded. */
  context: THREE.Group | null;
  terrain: SiteTerrain | null;
  yaw: number;
  pitch: number;
  baseRef: XRReferenceSpace | null;
  envTex: THREE.Texture;
  /** The real photographed sky, once loaded; used outdoors. */
  skyEnv: THREE.Texture | null;
  /** Environment strength by day (higher once the real sky has loaded). */
  envDay: number;
  /** Ambient occlusion, lamp glow and smooth edges; null when not created. */
  finisher: Finisher | null;
  /** Use the finisher (desktop default; phones opt in; never in VR). */
  hq: boolean;
  /** The person set Best picture themselves; the frame-time watch keeps their choice. */
  hqChosen: boolean;
  /** A standing person beside the house, for scale. */
  person: THREE.Group;
  /** Ambient, direct, task and feature lights for the current house. */
  rig: LightingRig | null;
};

type Imagery = { canvas: HTMLCanvasElement; tint: number; zoom: number } | null;

function todayIso() {
  const d = new Date(Date.now() + 3 * 3600_000);
  return d.toISOString().slice(0, 10);
}

/** Esri World Imagery cropped to the terrain square, plus its average colour. */
async function loadSiteImagery(lat: number, lng: number): Promise<Imagery> {
  // Sharpest first; step down where Esri has no imagery that sharp.
  for (const zoom of [IMAGERY_ZOOM, IMAGERY_ZOOM - 1, IMAGERY_ZOOM - 2]) {
    const got = await loadSiteImageryAt(lat, lng, zoom);
    if (got) return got;
  }
  return null;
}

async function loadSiteImageryAt(
  lat: number,
  lng: number,
  zoom: number,
  spanM = SITE_SPAN_M,
): Promise<Imagery> {
  const block = imageryTiles(lat, lng, zoom, 2);
  if (!block) return null;
  const mosaic = document.createElement("canvas");
  mosaic.width = block.sizePx;
  mosaic.height = block.sizePx;
  const mctx = mosaic.getContext("2d");
  if (!mctx) return null;
  const imgs = await Promise.all(block.tiles.map((t) => loadTileImage(t.src)));
  let loaded = 0;
  imgs.forEach((img, i) => {
    if (!img) return;
    loaded++;
    mctx.drawImage(img, block.tiles[i].px, block.tiles[i].py, 256, 256);
  });
  if (loaded < block.tiles.length * 0.6) return null;
  const span = Math.round(spanM / metresPerPixel(lat, zoom));
  const crop = document.createElement("canvas");
  crop.width = span;
  crop.height = span;
  const cctx = crop.getContext("2d");
  if (!cctx) return null;
  cctx.drawImage(
    mosaic,
    block.pointPx.x - span / 2,
    block.pointPx.y - span / 2,
    span,
    span,
    0,
    0,
    span,
    span,
  );
  try {
    const probe = document.createElement("canvas");
    probe.width = 64;
    probe.height = 64;
    const pctx = probe.getContext("2d");
    if (pctx) {
      pctx.drawImage(crop, 0, 0, 64, 64);
      // A blank "no imagery at this zoom" placeholder: try a coarser level.
      if (!hasMapDetail(pctx.getImageData(0, 0, 64, 64).data)) return null;
    }
  } catch {
    /* unreadable: use it as it is */
  }
  let tint = 0x8a8466;
  try {
    const one = document.createElement("canvas");
    one.width = 1;
    one.height = 1;
    const octx = one.getContext("2d");
    if (octx) {
      octx.drawImage(crop, 0, 0, 1, 1);
      const [r, g, b] = octx.getImageData(0, 0, 1, 1).data;
      tint = (r << 16) | (g << 8) | b;
    }
  } catch {
    /* tainted canvas — keep the default tint */
  }
  return { canvas: crop, tint, zoom };
}

export default function SiteViewer({ params }: { params: SiteParams }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const eng = useRef<Engine | null>(null);
  const modeRef = useRef<"orbit" | "walk">("orbit");
  const keys = useRef(new Set<string>());
  const touchMove = useRef(0);
  /** On-screen pad: step sideways (-1 left, 1 right) and turn (-1 left, 1 right). */
  const touchSide = useRef(0);
  const touchTurn = useRef(0);
  /** A room to stand in when walk mode starts (from "Go to a room"). */
  const jumpRef = useRef<{ x: number; z: number; yaw: number } | null>(null);
  /** The film tour: when it started (performance.now) and the site it films. */
  const tourRef = useRef<{ start: number; site: TourSite; onEnd: () => void } | null>(null);
  const [touring, setTouring] = useState(false);
  const [hdState, setHdState] = useState<"idle" | "busy" | "done" | "error">("idle");

  const [terrain, setTerrain] = useState<SiteTerrain | null>(null);
  /** OpenStreetMap footprints around the site; null while loading or unavailable. */
  const [nearby, setNearby] = useState<NearbyBuilding[] | null>(null);
  const [nearbyInfra, setNearbyInfra] = useState<InfraLine[]>([]);
  /** "model": the surroundings drawn in the same style as the house. */
  const [ctxStyle, setCtxStyle] = useState<ContextStyle>("real");
  /** The land around the plot (1.6 km), and its imagery; null when unavailable. */
  const [contextTerrain, setContextTerrain] = useState<ContextTerrain | null>(null);
  const [contextImagery, setContextImagery] = useState<Imagery>(null);
  /** Surrounding relief exaggeration for readability (1 = true scale). */
  const [relief, setRelief] = useState(1);
  const [neighbourCount, setNeighbourCount] = useState(0);
  const [imagery, setImagery] = useState<Imagery | "loading">("loading");
  const [mode, setMode] = useState<"orbit" | "walk">("orbit");
  const [date, setDate] = useState(todayIso);
  const [hour, setHour] = useState(10);
  const [sun, setSun] = useState<{ az: number; el: number } | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [vrSupported, setVrSupported] = useState<boolean | null>(null);
  const [arSupported, setArSupported] = useState(false);
  const arStage = useRef<XrStage | null>(null);
  const arStarting = useRef(false);
  const arOverlay = useRef<HTMLDivElement>(null);
  const [arState, setArState] = useState<XrStatus | null>(null);
  const [arError, setArError] = useState<string | null>(null);
  const [inVr, setInVr] = useState(false);
  const [vrError, setVrError] = useState<string | null>(null);
  const [platform, setPlatform] = useState<LabPlatform>("desktop");
  const [coarse, setCoarse] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [stacked, setStacked] = useState(false);
  /** Best picture: soft shadows where things meet, lamp glow, smooth edges. */
  const [hq, setHq] = useState(false);
  /** Why "Best picture" was switched off by itself, if it was. */
  const [hqNote, setHqNote] = useState<string | null>(null);
  const slowRef = useRef<() => void>(() => undefined);
  slowRef.current = () => {
    setHq(false);
    setHqNote("Turned off by itself to keep the view smooth on this device.");
  };
  const [style, setStyle] = useState<DesignStyle | null>(null);
  const styleRef = useRef<DesignStyle | null>(null);
  styleRef.current = style;
  /** True between dusk and dawn: the house lights are on. */
  const nightRef = useRef(false);
  /** Interior and exterior lighting: layers, dimmers, colour. */
  const [lighting, setLighting] = useState<LightingState>(DEFAULT_LIGHTING);
  const lightingRef = useRef(lighting);
  lightingRef.current = lighting;
  const [seeInside, setSeeInside] = useState(false);
  const [cinematic, setCinematic] = useState(false);
  const [info, setInfo] = useState<{ house: SiteHouse; plan: FoundationPlan } | null>(null);
  const [usdzUrl, setUsdzUrl] = useState<string | null>(null);
  /** A film or 360° export in progress; the live view pauses while it renders. */
  const [filmJob, setFilmJob] = useState<FilmJob>(null);
  const [simMsg, setSimMsg] = useState<string | null>(null);
  const [photoJob, setPhotoJob] = useState<PhotorealJob>(null);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [busy3d, setBusy3d] = useState(false);
  const [rigCounts, setRigCounts] = useState<ReturnType<LightingRig["counts"]> | null>(null);
  const exportingRef = useRef(false);
  const filmAbort = useRef<AbortController | null>(null);
  const [glbState, setGlbState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [packState, setPackState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const [fileError, setFileError] = useState<string | null>(null);

  modeRef.current = mode;
  const seeInsideRef = useRef(false);
  seeInsideRef.current = seeInside;

  /* ---------------- house placement (on build, terrain or stack change) */
  const placeHouse = useCallback(
    (stack: boolean, reframe = true) => {
      const e = eng.current;
      if (!e) return;
      for (const child of [...e.root.children]) {
        e.root.remove(child);
        disposeSubtree(child);
      }
      const built = buildSiteHouse({
        structure: params.structure,
        typology: params.typology,
        floorAreaM2: params.floorAreaM2,
        stacked: stack,
        style: styleRef.current,
      });
      const t = e.terrain;
      const samples: number[] = [];
      for (const r of built.groundRects)
        for (const x of [r.x0, (r.x0 + r.x1) / 2, r.x1])
          for (const z of [r.z0, (r.z0 + r.z1) / 2, r.z1]) samples.push(t ? heightAt(t, x, z) : 0);
      const hi = Math.max(...samples);
      const lo = Math.min(...samples);
      const terrainKnown = t?.kind === "terrain";
      const plan = planFoundation({
        structure: params.structure,
        dropM: terrainKnown ? hi - lo : null,
        stacked: built.levels > 1,
        source: t?.kind === "terrain" ? `${t.dataset} (${t.resolution})` : null,
      });
      const floorY = hi + plan.clearanceM;
      e.root.add(built.group);
      e.root.add(buildFoundation(built, plan, floorY - lo + EMBED_M));
      e.root.position.set(0, floorY, 0);
      for (const o of built.cutaway) o.visible = !seeInsideRef.current;
      e.rig = new LightingRig(built, window.matchMedia("(pointer: coarse)").matches);
      e.rig.apply(lightingRef.current, nightRef.current);
      setRigCounts(e.rig.counts());
      const px = built.lengthM / 2 + 1.2;
      const pz = built.widthM / 2 + 1.6;
      e.person.position.set(px, t ? heightAt(t, px, pz) : 0, pz);
      e.person.rotation.y = -0.6;
      e.built = built;
      e.plan = plan;
      e.dropM = terrainKnown ? hi - lo : null;
      e.floorY = floorY;
      // Front steps where the floor stands above the ground at the door.
      e.stair = null;
      if (built.entry) {
        const en = built.entry;
        const groundOut = (out: number) =>
          t ? heightAt(t, en.x + en.dx * out, en.z + en.dz * out) : 0;
        let sp = planStair(floorY + LANDING_TOP_M - groundOut(1.2));
        if (sp) sp = planStair(floorY + LANDING_TOP_M - groundOut(sp.runM));
        if (sp) {
          const foot = groundOut(sp.runM);
          e.root.add(
            buildEntryStair(
              en,
              sp,
              foot - floorY,
              new THREE.MeshStandardMaterial({ color: 0xa6a298, roughness: 0.95 }),
            ),
          );
        }
        e.stair = { entry: en, plan: sp };
      }
      e.colliders = built.colliders.map((b) =>
        b.clone().translate(new THREE.Vector3(0, floorY, 0)),
      );
      const size = Math.max(built.lengthM, built.widthM);
      const sc = e.sun.shadow.camera as THREE.OrthographicCamera;
      const half = Math.max(30, size * 0.9);
      sc.left = -half;
      sc.right = half;
      sc.top = half;
      sc.bottom = -half;
      sc.updateProjectionMatrix();
      if (reframe && modeRef.current === "orbit") frameOrbit(e);
      setInfo({ house: built, plan });
      // Swap the box sofas for real models once they have downloaded.
      void upgradeFurniture(built.group).then((n) => {
        // Read by browser tests: how many real models replaced boxes.
        if (n > 0) e.renderer.domElement.dataset.realModels = String(n);
      });
    },
    [params.structure, params.typology, params.floorAreaM2],
  );

  /* ---------------- engine (once) */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setPlatform(labPlatformFromUA(navigator.userAgent, navigator.maxTouchPoints));
    setCoarse(window.matchMedia("(pointer: coarse)").matches);
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setReduced(reducedMotion);
    const coarsePointer = window.matchMedia("(pointer: coarse)").matches;
    setHq(!coarsePointer);
    preloadRealFurniture();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch (err) {
      setWebglError((err as Error)?.message ?? "WebGL unavailable");
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType("local-floor");
    const canvas = renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.touchAction = "none";
    canvas.setAttribute("aria-label", "Schematic site model viewer");
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc9d7e3);
    scene.fog = new THREE.Fog(0xc9d7e3, 320, 2400);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    scene.environment = envTex;
    scene.environmentIntensity = 0.45;

    const sky = new Sky();
    sky.scale.setScalar(2400);
    const su = sky.material.uniforms;
    su["turbidity"].value = 5;
    su["rayleigh"].value = 1.4;
    su["mieCoefficient"].value = 0.004;
    su["mieDirectionalG"].value = 0.8;
    scene.add(sky);

    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 3000);
    camera.rotation.order = "YXZ";
    camera.position.set(16, 9, 20);

    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = !reducedMotion;
    controls.target.set(0, 1.2, 0);
    controls.maxPolarAngle = Math.PI / 2 - 0.03;
    // Far enough to take in the surrounding hills, near enough to stay out of the haze.
    controls.maxDistance = 650;
    controls.autoRotateSpeed = 0.5;

    const hemi = new THREE.HemisphereLight(0xdfe9ff, 0x6b5b40, 0.5);
    const sunLight = new THREE.DirectionalLight(0xfff1dc, 3.0);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    const sc = sunLight.shadow.camera as THREE.OrthographicCamera;
    sc.near = 1;
    sc.far = 260;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    scene.add(hemi, sunLight, sunLight.target);

    const root = new THREE.Group();
    root.name = "house-on-site";
    scene.add(root);
    const person = scaleFigure();
    scene.add(person);

    eng.current = {
      renderer,
      scene,
      camera,
      controls,
      sun: sunLight,
      hemi,
      sky,
      root,
      built: null,
      plan: null,
      dropM: null,
      floorY: 0,
      stair: null,
      colliders: [],
      ground: null,
      neighbours: null,
      context: null,
      infra: null,
      terrain: null,
      yaw: 0,
      pitch: 0,
      baseRef: null,
      envTex,
      skyEnv: null,
      envDay: ENV_DAY_STUDIO,
      finisher: null,
      hq: !coarsePointer,
      hqChosen: false,
      person,
      rig: null,
    };
    // The real photographed sky replaces the studio light when it arrives.
    let alive = true;
    void loadQuality()
      .then((m) => m.loadSkyEnvironment(renderer))
      .catch(() => null)
      .then((sky) => {
        const e = eng.current;
        if (!sky) return;
        if (!alive || !e) {
          sky.dispose();
          return;
        }
        e.skyEnv = sky;
      });

    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      eng.current?.finisher?.setSize(w, h, renderer.getPixelRatio());
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    /* ---- look input */
    const look = (dx: number, dy: number) => {
      const e = eng.current;
      if (!e) return;
      e.yaw -= dx * 0.0025;
      e.pitch = Math.max(-1.4, Math.min(1.4, e.pitch - dy * 0.0025));
    };
    const onMouseMove = (ev: MouseEvent) => {
      if (modeRef.current === "walk" && document.pointerLockElement === canvas)
        look(ev.movementX, ev.movementY);
    };
    let drag: { id: number; x: number; y: number } | null = null;
    const onPointerDown = (ev: PointerEvent) => {
      if (modeRef.current !== "walk") return;
      if (ev.pointerType === "mouse") {
        if (document.pointerLockElement !== canvas) void canvas.requestPointerLock?.();
        return;
      }
      drag = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (!drag || drag.id !== ev.pointerId) return;
      look(ev.clientX - drag.x, ev.clientY - drag.y);
      drag.x = ev.clientX;
      drag.y = ev.clientY;
    };
    const onPointerUp = () => {
      drag = null;
    };
    const onKey = (down: boolean) => (ev: KeyboardEvent) => {
      const k = ev.key.toLowerCase();
      if (!["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k))
        return;
      if (modeRef.current !== "walk") return;
      if (down) keys.current.add(k);
      else keys.current.delete(k);
    };
    const kd = onKey(true);
    const ku = onKey(false);
    document.addEventListener("mousemove", onMouseMove);
    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerUp);
    canvas.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);

    /* ---- VR teleport */
    const raycaster = new THREE.Raycaster();
    const tmpM = new THREE.Matrix4();
    const teleportTo = (p: THREE.Vector3) => {
      const e = eng.current;
      if (!e?.baseRef || typeof XRRigidTransform === "undefined") return;
      const t = new XRRigidTransform(
        { x: -p.x, y: -p.y, z: -p.z, w: 1 },
        { x: 0, y: 0, z: 0, w: 1 },
      );
      renderer.xr.setReferenceSpace(e.baseRef.getOffsetReferenceSpace(t));
    };
    for (const i of [0, 1]) {
      const ctrl = renderer.xr.getController(i);
      ctrl.addEventListener("select", () => {
        const e = eng.current;
        if (!e || arStage.current) return;
        tmpM.identity().extractRotation(ctrl.matrixWorld);
        raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
        raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tmpM);
        const hit = raycaster.intersectObjects([...(e.ground ? [e.ground] : []), e.root], true)[0];
        if (hit) teleportTo(hit.point);
      });
      scene.add(ctrl);
    }
    const onSessionStart = () => {
      const e = eng.current;
      if (!e) return;
      setInVr(true);
      if (arStarting.current) return; // AR places the model itself
      e.baseRef = renderer.xr.getReferenceSpace();
      // Stand at the foot of the front steps (or in front of the house).
      const w = e.stair ? walkStart(e.stair.entry, e.stair.plan) : null;
      const x = w?.x ?? 0;
      const z = w?.z ?? (e.built?.widthM ?? 10) / 2 + 6;
      teleportTo(new THREE.Vector3(x, e.terrain ? heightAt(e.terrain, x, z) : 0, z));
    };
    const onSessionEnd = () => {
      if (eng.current) eng.current.baseRef = null;
      setInVr(false);
    };
    renderer.xr.addEventListener("sessionstart", onSessionStart);
    renderer.xr.addEventListener("sessionend", onSessionEnd);
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (xr?.isSessionSupported)
      void xr
        .isSessionSupported("immersive-vr")
        .then(setVrSupported)
        .catch(() => setVrSupported(false));
    else setVrSupported(false);
    void xrSupport().then((s) => setArSupported(s.ar));

    /* ---- loop */
    const clock = new THREE.Clock();
    const fwd = new THREE.Vector3();
    const right = new THREE.Vector3();
    const blocked = (x: number, z: number, feet: number) =>
      (eng.current?.colliders ?? []).some(
        (b) =>
          x > b.min.x - RADIUS_M &&
          x < b.max.x + RADIUS_M &&
          z > b.min.z - RADIUS_M &&
          z < b.max.z + RADIUS_M &&
          feet + 0.3 < b.max.y &&
          feet + BODY_M > b.min.y,
      );
    // Frame-time watch: if the device cannot keep up, drop the effects, then
    // the pixel density, so the view stays smooth rather than sharp and slow.
    // It judges by elapsed time (every 3 s), not by a frame count, so a device
    // drawing only a frame or two a second is caught within seconds too.
    let winStart = performance.now();
    let winFrames = 0;
    const restartWatch = () => {
      winStart = performance.now();
      winFrames = 0;
    };
    // A hidden tab stops drawing; its first frame back is not a slow frame.
    document.addEventListener("visibilitychange", restartWatch);
    renderer.setAnimationLoop(() => {
      const e = eng.current;
      // A film export drives the renderer itself, frame by frame.
      if (!e || exportingRef.current) return;
      const now = performance.now();
      if (renderer.xr.isPresenting) restartWatch();
      else {
        winFrames++;
        const span = now - winStart;
        if (span >= GOVERNOR_WINDOW_MS && winFrames >= 2) {
          if (span / winFrames > SLOW_FRAME_MS) {
            if (e.hq && !e.hqChosen) slowRef.current();
            else if (renderer.getPixelRatio() > 1) {
              renderer.setPixelRatio(1);
              resize();
            }
          }
          restartWatch();
        }
      }
      const dt = Math.min(clock.getDelta(), 0.05);
      const tour = tourRef.current;
      if (tour && !renderer.xr.isPresenting) {
        const pose = tourPose(tour.site, (now - tour.start) / 1000);
        if (pose) {
          e.camera.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
          e.camera.lookAt(pose.look.x, pose.look.y, pose.look.z);
          if (e.camera.fov !== pose.fov) {
            e.camera.fov = pose.fov;
            e.camera.updateProjectionMatrix();
          }
        } else tour.onEnd();
      } else if (!renderer.xr.isPresenting) {
        if (modeRef.current === "walk") {
          const k = keys.current;
          let f = touchMove.current;
          let s = touchSide.current;
          if (touchTurn.current) e.yaw -= touchTurn.current * 1.5 * dt;
          if (k.has("w") || k.has("arrowup")) f += 1;
          if (k.has("s") || k.has("arrowdown")) f -= 1;
          if (k.has("d") || k.has("arrowright")) s += 1;
          if (k.has("a") || k.has("arrowleft")) s -= 1;
          fwd.set(-Math.sin(e.yaw), 0, -Math.cos(e.yaw));
          right.set(Math.cos(e.yaw), 0, -Math.sin(e.yaw));
          const dx = (fwd.x * f + right.x * s) * WALK_SPEED * dt;
          const dz = (fwd.z * f + right.z * s) * WALK_SPEED * dt;
          const p = e.camera.position;
          const feetAt = (x: number, z: number) => {
            const onSteps = e.stair
              ? feetOnEntry(e.stair.entry, e.stair.plan, e.floorY, x, z)
              : null;
            if (onSteps !== null) return onSteps;
            const g = e.terrain ? heightAt(e.terrain, x, z) : 0;
            return insideHouse(e, x, z) ? Math.max(g, e.floorY + 0.12) : g;
          };
          if (dx && !blocked(p.x + dx, p.z, feetAt(p.x + dx, p.z))) p.x += dx;
          if (dz && !blocked(p.x, p.z + dz, feetAt(p.x, p.z + dz))) p.z += dz;
          p.x = Math.max(-95, Math.min(95, p.x));
          p.z = Math.max(-95, Math.min(95, p.z));
          p.y = feetAt(p.x, p.z) + EYE_M;
          e.camera.rotation.set(e.pitch, e.yaw, 0, "YXZ");
        } else {
          e.controls.update();
        }
      }
      // Outdoors the real sky lights the scene; indoors the neutral studio
      // light reads better (a room is lit by its own walls, not the sky).
      if (e.skyEnv) {
        const c = e.camera.position;
        const indoors = insideHouse(e, c.x, c.z) && c.y < e.floorY + 3.2;
        const want = indoors ? e.envTex : e.skyEnv;
        if (e.scene.environment !== want) {
          e.scene.environment = want;
          e.envDay = indoors ? ENV_DAY_STUDIO : ENV_DAY_SKY;
          if (e.scene.environmentIntensity > 0.1) e.scene.environmentIntensity = e.envDay;
        }
      }
      arStage.current?.update();
      const fin = e.hq && !renderer.xr.isPresenting ? e.finisher : null;
      if (fin) fin.render(e.camera);
      else renderer.render(e.scene, e.camera);
      // Read by browser tests and support: when the first frame was drawn,
      // whether the effects are drawing, and the pixel density in use.
      const ds = canvas.dataset;
      if (!ds.firstFrameMs) ds.firstFrameMs = String(Math.round(now));
      const fx = fin ? "on" : "off";
      if (ds.effects !== fx) ds.effects = fx;
      const pr = String(renderer.getPixelRatio());
      if (ds.pixelRatio !== pr) ds.pixelRatio = pr;
    });

    placeHouse(false);

    return () => {
      alive = false;
      renderer.setAnimationLoop(null);
      document.removeEventListener("visibilitychange", restartWatch);
      ro.disconnect();
      document.removeEventListener("mousemove", onMouseMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      renderer.xr.removeEventListener("sessionstart", onSessionStart);
      renderer.xr.removeEventListener("sessionend", onSessionEnd);
      void renderer.xr
        .getSession()
        ?.end()
        .catch(() => undefined);
      controls.dispose();
      disposeSubtree(scene);
      eng.current?.envTex.dispose();
      eng.current?.skyEnv?.dispose();
      eng.current?.finisher?.dispose();
      renderer.dispose();
      canvas.remove();
      eng.current = null;
    };
    // Engine is built once per mounted params set; the route remounts on change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------- terrain (one request) and satellite imagery */
  useEffect(() => {
    let alive = true;
    void loadSiteTerrain(params.lat, params.lng, (locations) =>
      getElevationSamples({ data: { locations } }),
    ).then((t) => {
      if (alive) setTerrain(t);
    });
    if (params.lat !== null && params.lng !== null) {
      const lat = params.lat;
      const lng = params.lng;
      void loadContextTerrain(lat, lng, SITE_SPAN_M / 2, browserTileFetcher)
        .catch(() => null)
        .then((c) => {
          if (alive) setContextTerrain(c);
        });
      void loadSiteImageryAt(lat, lng, 16, CONTEXT_SPAN_M)
        .catch(() => null)
        .then((img) => {
          if (alive) setContextImagery(img);
        });
      void loadSiteImagery(params.lat, params.lng)
        .catch(() => null)
        .then((img) => {
          if (alive) setImagery(img);
        });
    } else setImagery(null);
    return () => {
      alive = false;
    };
  }, [params.lat, params.lng]);

  /* ---------------- neighbouring buildings (OpenStreetMap) */
  useEffect(() => {
    if (params.lat === null || params.lng === null) return;
    let alive = true;
    void getNearbyBuildings({ data: { lat: params.lat, lng: params.lng, refresh: false } })
      .then((r) => {
        if (alive) {
          setNearby(r.status === "ok" ? r.buildings : []);
          setNearbyInfra(r.status === "ok" ? (r.infrastructure ?? []) : []);
        }
      })
      .catch(() => {
        if (alive) setNearby([]);
      });
    return () => {
      alive = false;
    };
  }, [params.lat, params.lng]);

  useEffect(() => {
    const e = eng.current;
    if (!e || !terrain || !nearby || params.lat === null || params.lng === null) return;
    if (e.neighbours) {
      e.scene.remove(e.neighbours);
      disposeSubtree(e.neighbours);
      e.neighbours = null;
    }
    const half = e.built ? Math.max(e.built.lengthM, e.built.widthM) / 2 + 3 : 12;
    const ground = groundAtFactory(terrain, contextTerrain, relief);
    const list = localNeighbours(
      nearby,
      { lat: params.lat, lng: params.lng },
      contextTerrain
        ? BUILDINGS_RADIUS_M - 5
        : (terrain.kind === "terrain" ? terrain.spanM : SITE_SPAN_M) / 2 - 5,
      { halfX: half, halfZ: half },
    );
    e.neighbours =
      ctxStyle === "model"
        ? buildModelNeighbours(
            list.map((b, i) => ({ id: i, ...b })),
            ground,
            "model",
          )
        : buildNeighbourGroup(list, ground);
    e.scene.add(e.neighbours);
    setNeighbourCount(list.length);
    // The house size only changes the clear zone slightly; terrain and data drive this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearby, terrain, ctxStyle, contextTerrain, relief]);

  /* ---------------- roads, railways and power lines (OpenStreetMap) */
  useEffect(() => {
    const e = eng.current;
    if (!e || !terrain || params.lat === null || params.lng === null) return;
    if (e.infra) {
      e.scene.remove(e.infra);
      disposeSubtree(e.infra);
      e.infra = null;
    }
    if (!nearbyInfra.length) return;
    const lat = params.lat;
    const lng = params.lng;
    const half = contextTerrain
      ? BUILDINGS_RADIUS_M
      : (terrain.kind === "terrain" ? terrain.spanM : SITE_SPAN_M) / 2 - 2;
    const lines: LocalInfra[] = nearbyInfra
      .map((l) => ({
        id: l.id,
        kind: l.kind,
        widthM: l.widthM,
        name: l.name,
        points: l.points
          .map((q) => toLocalMetres(q.lat, q.lng, lat, lng))
          .filter((p) => Math.abs(p.x) <= half && Math.abs(p.z) <= half),
      }))
      .filter((l) => l.points.length >= 2);
    e.infra = buildInfrastructure(
      lines,
      groundAtFactory(terrain, contextTerrain, relief),
      ctxStyle,
    );
    e.scene.add(e.infra);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearbyInfra, terrain, ctxStyle, contextTerrain, relief]);

  /* ---------------- ground mesh, then the house on it */
  useEffect(() => {
    const e = eng.current;
    if (!e || !terrain) return;
    if (e.ground) {
      e.scene.remove(e.ground);
      disposeSubtree(e.ground);
    }
    e.terrain = terrain;
    e.ground = buildGround(
      terrain,
      imagery === "loading" || ctxStyle === "model" ? null : imagery,
      e.renderer,
    );
    e.scene.add(e.ground);
    placeHouse(stacked);
    // Rebuilding the house on every imagery change is unnecessary; terrain and stack drive it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [terrain, imagery, ctxStyle]);

  /* ---------------- the land around the plot (1.6 km) */
  // Run after ground rebuilds so the new apron, not the discarded one, is lowered.
  useEffect(() => {
    const e = eng.current;
    if (!e || !terrain) return;
    if (e.context) {
      e.scene.remove(e.context);
      disposeSubtree(e.context);
      e.context = null;
    }
    const apron = e.ground?.getObjectByName("apron");
    if (!contextTerrain) {
      if (apron) apron.visible = true;
      return;
    }
    e.context = buildContextGround(
      terrain,
      contextTerrain,
      relief,
      ctxStyle === "model" ? null : contextImagery,
      e.renderer,
    );
    e.scene.add(e.context);
    // The flat apron would hide valleys: drop it below the lowest surrounding ground.
    if (apron) {
      const low = Math.min(...contextTerrain.heights.flat()) * relief;
      apron.position.y = Math.min(apron.position.y, low - 2);
    }
  }, [terrain, contextTerrain, contextImagery, relief, ctxStyle, imagery]);

  useEffect(() => {
    if (eng.current?.terrain) placeHouse(stacked);
  }, [stacked, placeHouse]);

  useEffect(() => {
    const e = eng.current;
    if (!e) return;
    e.hq = hq;
    // Sharper sun shadows with Best picture on a computer; phones keep the lighter map.
    const shadowPx = hq && !window.matchMedia("(pointer: coarse)").matches ? 4096 : 2048;
    if (e.sun.shadow.mapSize.x !== shadowPx) {
      e.sun.shadow.mapSize.set(shadowPx, shadowPx);
      e.sun.shadow.map?.dispose();
      e.sun.shadow.map = null;
    }
    if (!hq || e.finisher) return;
    let alive = true;
    void loadQuality()
      .then((m) => {
        const cur = eng.current;
        if (!alive || !cur || cur.finisher) return;
        const fin = m.createFinisher(cur.renderer, cur.scene, cur.camera);
        const size = cur.renderer.getSize(new THREE.Vector2());
        fin.setSize(size.x, size.y, cur.renderer.getPixelRatio());
        fin.setNight(nightRef.current);
        fin.setGrade(1);
        cur.finisher = fin;
      })
      .catch(() => {
        if (alive) {
          setHq(false);
          setHqNote("Best picture is not available in this browser.");
        }
      });
    return () => {
      alive = false;
    };
  }, [hq]);

  // A new design style rebuilds the house in place, keeping the camera.
  useEffect(() => {
    if (eng.current?.terrain) placeHouse(stacked, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [style]);

  useEffect(() => {
    const e = eng.current;
    if (!e?.built) return;
    for (const o of e.built.cutaway) o.visible = !seeInside;
  }, [seeInside, info]);

  useEffect(() => {
    const e = eng.current;
    if (!e) return;
    e.controls.autoRotate = cinematic && !reduced && mode === "orbit";
    if (cinematic && mode === "orbit") frameOrbit(e, true);
  }, [cinematic, reduced, mode]);

  /* ---------------- lighting controls */
  useEffect(() => {
    eng.current?.rig?.apply(lighting, nightRef.current);
  }, [lighting]);

  /* ---------------- sun */
  useEffect(() => {
    const lat = params.lat ?? -1.2921;
    const lng = params.lng ?? 36.8219;
    const pos = solarPosition(eatInstant(date, hour), lat, lng);
    setSun({ az: pos.azimuthDeg, el: pos.elevationDeg });
    const e = eng.current;
    if (!e) return;
    const [x, y, z] = sunDirection(pos.azimuthDeg, pos.elevationDeg);
    e.sun.position.set(x * 120, y * 120, z * 120);
    e.sun.target.position.set(0, 0, 0);
    const up = pos.elevationDeg > 0;
    e.sun.intensity = up ? 3.0 * Math.min(1, pos.elevationDeg / 12 + 0.2) : 0;
    e.hemi.intensity = up ? 0.5 : 0.08;
    e.scene.environmentIntensity = up ? e.envDay : 0.06;
    (e.sky.material.uniforms["sunPosition"].value as THREE.Vector3).set(x, y, z);
    e.sky.visible = up;
    // House lights come on from just before sunset.
    nightRef.current = pos.elevationDeg < 4;
    e.rig?.apply(lightingRef.current, nightRef.current);
    e.finisher?.setNight(nightRef.current);
    const bg = up ? 0xc9d7e3 : 0x141c2a;
    (e.scene.background as THREE.Color).setHex(bg);
    (e.scene.fog as THREE.Fog).color.setHex(bg);
  }, [date, hour, params.lat, params.lng]);

  /* ---------------- mode switch */
  useEffect(() => {
    const e = eng.current;
    if (!e) return;
    keys.current.clear();
    touchMove.current = 0;
    touchSide.current = 0;
    touchTurn.current = 0;
    if (mode === "walk") {
      e.controls.enabled = false;
      e.controls.autoRotate = false;
      const jump = jumpRef.current;
      jumpRef.current = null;
      if (jump) {
        e.camera.position.set(jump.x, e.floorY + 0.12 + EYE_M, jump.z);
        e.yaw = jump.yaw;
      } else if (e.stair) {
        // Start at the foot of the front steps, facing the door.
        const w = walkStart(e.stair.entry, e.stair.plan);
        e.camera.position.set(w.x, (e.terrain ? heightAt(e.terrain, w.x, w.z) : 0) + EYE_M, w.z);
        e.yaw = w.yaw;
      } else {
        const z = (e.built?.widthM ?? 10) / 2 + 6;
        e.camera.position.set(0, (e.terrain ? heightAt(e.terrain, 0, z) : 0) + EYE_M, z);
        e.yaw = 0;
      }
      e.pitch = 0;
    } else {
      if (document.pointerLockElement) document.exitPointerLock();
      e.controls.enabled = true;
      frameOrbit(e);
    }
  }, [mode]);

  const enterVr = useCallback(async () => {
    setVrError(null);
    const e = eng.current;
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!e || !xr) return;
    try {
      const session = await xr.requestSession("immersive-vr", {
        optionalFeatures: ["local-floor", "hand-tracking"],
      });
      await e.renderer.xr.setSession(session);
    } catch (err) {
      setVrError(`VR could not start: ${(err as Error)?.message ?? "session rejected"}`);
    }
  }, []);

  /** Your own house in AR: a model on a table, or full size on open ground. */
  const enterAr = useCallback(async (mode: "ar-table" | "ar-full") => {
    const e = eng.current;
    if (!e || arStage.current) return;
    setArError(null);
    const controllers = new Set<THREE.Object3D>([0, 1].map((i) => e.renderer.xr.getController(i)));
    const size = e.built ? Math.max(e.built.lengthM, e.built.widthM) : 12;
    arStarting.current = true;
    try {
      arStage.current = await startXr(mode, {
        renderer: e.renderer,
        scene: e.scene,
        camera: e.camera,
        content: e.scene.children.filter((o) => !controllers.has(o)),
        hideInAr: [e.sky],
        hideInFullAr: [e.ground, e.neighbours, e.infra, e.person].filter(
          (x): x is NonNullable<typeof x> => !!x,
        ),
        vrStart: new THREE.Vector3(0, e.floorY, 0),
        arCentre: new THREE.Vector3(0, e.floorY, 0),
        arRadiusM: Math.max(25, size * 1.8),
        overlay: arOverlay.current,
        onChange: (st) => {
          if (st.ended) {
            arStage.current = null;
            setArState(null);
          } else setArState(st);
        },
      });
    } catch (err) {
      arStage.current = null;
      setArError(`AR could not start: ${(err as Error)?.message ?? "the device said no"}`);
    } finally {
      arStarting.current = false;
    }
  }, []);

  const fileBase = `halisia-${params.typology}-${params.structure}${stacked ? "-stacked" : ""}`;

  /** Export the house and footings with the floor at the model origin. */
  const withOriginAtFloor = async <T,>(fn: (root: THREE.Group) => Promise<T>) => {
    const e = eng.current;
    if (!e) throw new Error("The 3D view is not ready yet.");
    const y = e.root.position.y;
    e.root.position.y = 0;
    e.root.updateMatrixWorld(true);
    try {
      return await fn(e.root);
    } finally {
      e.root.position.y = y;
      e.root.updateMatrixWorld(true);
    }
  };

  const saveGlb = useCallback(async () => {
    setGlbState("busy");
    setFileError(null);
    try {
      const glb = (await withOriginAtFloor(async (root) => {
        const { result } = await withJpegTextures(root, () =>
          new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: 2048 }),
        );
        return result;
      })) as ArrayBuffer;
      deliverBlob(new Blob([glb], { type: "model/gltf-binary" }), `${fileBase}.glb`);
      setGlbState("done");
    } catch (err) {
      setGlbState("error");
      setFileError(
        `The 3D model could not be saved: ${(err as Error)?.message ?? "export failed"}`,
      );
    }
  }, [fileBase]);

  const prepareQuickLook = useCallback(async () => {
    setFileError(null);
    try {
      const usdz = await withOriginAtFloor((root) => new USDZExporter().parseAsync(root));
      setUsdzUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(new Blob([usdz as BlobPart], { type: "model/vnd.usdz+zip" }));
      });
    } catch (err) {
      setFileError(`AR file could not be made: ${(err as Error)?.message ?? "export failed"}`);
    }
  }, []);
  useEffect(
    () => () => {
      if (usdzUrl) URL.revokeObjectURL(usdzUrl);
    },
    [usdzUrl],
  );

  const stopTour = useCallback(() => {
    if (!tourRef.current) return;
    tourRef.current = null;
    setTouring(false);
    const e = eng.current;
    if (!e) return;
    e.camera.fov = 50;
    e.camera.updateProjectionMatrix();
    e.controls.enabled = true;
    frameOrbit(e);
  }, []);

  const startTour = useCallback(() => {
    const e = eng.current;
    if (!e?.built || e.renderer.xr.isPresenting) return;
    const h = e.built;
    setCinematic(false);
    setMode("orbit");
    setSeeInside(false);
    e.controls.enabled = false;
    tourRef.current = {
      start: performance.now(),
      site: tourSiteOf(e, h),
      onEnd: stopTour,
    };
    setTouring(true);
  }, [stopTour]);

  // Leaving the view, or Escape, ends the tour.
  useEffect(() => {
    if (!touring) return;
    const onKey = (ev: KeyboardEvent) => ev.key === "Escape" && stopTour();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [touring, stopTour]);

  /** The current view as a large, finished photograph (4K on a computer, 1440p on a phone). */
  const saveHdPicture = useCallback(
    (format: "jpeg" | "webp" = "jpeg") => {
      const e = eng.current;
      if (!e || e.renderer.xr.isPresenting) return;
      setHdState("busy");
      setFileError(null);
      try {
        const blob = renderStill(e, window.matchMedia("(pointer: coarse)").matches, format);
        const ext = blob.type === "image/webp" ? "webp" : "jpg";
        deliverBlob(blob, `${fileBase}-hd${format === "webp" ? "-compact" : ""}.${ext}`);
        setHdState("done");
      } catch (err) {
        setHdState("error");
        setFileError(
          `The picture could not be made: ${(err as Error)?.message ?? "unknown error"}`,
        );
      }
    },
    [fileBase],
  );

  /* ---------------- photoreal (path traced) picture */
  const makePhotoreal = useCallback(
    async (o: {
      size: PhotorealSize;
      quality: PhotorealQuality;
      cinematic: boolean;
      format: "jpeg" | "webp";
    }) => {
      const e = eng.current;
      if (!e?.built || e.renderer.xr.isPresenting) return;
      stopTour();
      const ctl = new AbortController();
      filmAbort.current = ctl;
      const started = performance.now();
      setPhotoMsg(null);
      setPhotoJob({ progress: null, elapsedS: 0 });
      exportingRef.current = true;
      // Focus where the camera looks: the orbit target, or 4 m ahead when walking.
      const focusM =
        modeRef.current === "orbit" ? e.camera.position.distanceTo(e.controls.target) : 4;
      try {
        const blob = await renderPhotoreal(e, {
          width: o.size.width,
          height: o.size.height,
          quality: o.quality,
          cinematic: o.cinematic,
          focusM,
          format: o.format,
          signal: ctl.signal,
          onProgress: (p) =>
            setPhotoJob({ progress: p, elapsedS: (performance.now() - started) / 1000 }),
        });
        const ext = blob.type === "image/webp" ? "webp" : "jpg";
        deliverBlob(blob, `${fileBase}-photoreal-${o.size.key}.${ext}`);
        setPhotoMsg(
          `Saved the photoreal picture (${(blob.size / 1e6).toFixed(1)} MB, ${Math.round(
            (performance.now() - started) / 1000,
          )} s).`,
        );
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") console.error("Photoreal render failed", err);
        setPhotoMsg(
          (err as Error)?.name === "AbortError"
            ? "Render cancelled."
            : `The photoreal render could not finish: ${(err as Error)?.message ?? "unknown error"}`,
        );
      } finally {
        exportingRef.current = false;
        filmAbort.current = null;
        setPhotoJob(null);
      }
    },
    [fileBase, stopTour],
  );

  /* ---------------- films, 360° VR and 3D downloads */
  const makeFilm = useCallback(
    async (preset: FilmPreset) => {
      const e = eng.current;
      if (!e?.built || e.renderer.xr.isPresenting) return;
      stopTour();
      setCinematic(false);
      setMode("orbit");
      setSeeInside(false);
      const ctl = new AbortController();
      filmAbort.current = ctl;
      setSimMsg(null);
      setFilmJob({ preset, progress: null });
      exportingRef.current = true;
      try {
        const blob = await renderFilm(
          e,
          tourSiteOf(e, e.built),
          preset,
          (p) => setFilmJob({ preset, progress: p }),
          ctl.signal,
        );
        deliverBlob(blob, `${fileBase}-film-${preset.key}.mp4`);
        setSimMsg(
          `Saved ${preset.label} (${Math.round(blob.size / 1_000_000)} MB). Ready to upload to ${preset.platforms}.`,
        );
      } catch (err) {
        setSimMsg(
          (err as Error)?.name === "AbortError"
            ? "Export cancelled."
            : `The film could not be made: ${(err as Error)?.message ?? "unknown error"}`,
        );
      } finally {
        exportingRef.current = false;
        filmAbort.current = null;
        setFilmJob(null);
        const cur = eng.current;
        if (cur) frameOrbit(cur);
      }
    },
    [fileBase, stopTour],
  );

  const recordFilmFallback = useCallback(async () => {
    const e = eng.current;
    if (!e?.built) return;
    const site = tourSiteOf(e, e.built);
    const ctl = new AbortController();
    filmAbort.current = ctl;
    setFilmJob({
      preset: {
        key: "live",
        label: "live recording",
        platforms: "YouTube",
        width: 0,
        height: 0,
        bitrate: 10_000_000,
      },
      progress: null,
    });
    startTour();
    try {
      const blob = await recordCanvas(e.renderer.domElement, tourLength(site), ctl.signal);
      deliverBlob(blob, `${fileBase}-film.${blob.type.includes("mp4") ? "mp4" : "webm"}`);
      setSimMsg("Saved the recorded film.");
    } catch (err) {
      setSimMsg(`The film could not be recorded: ${(err as Error)?.message ?? "unknown error"}`);
    } finally {
      filmAbort.current = null;
      setFilmJob(null);
    }
  }, [fileBase, startTour]);

  const saveInteractive = useCallback(async () => {
    const e = eng.current;
    if (!e?.built) return;
    setBusy3d(true);
    setSimMsg(null);
    try {
      const glb = (await withOriginAtFloor(async (root) => {
        const { result } = await withJpegTextures(root, () =>
          new GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: 2048 }),
        );
        return result;
      })) as ArrayBuffer;
      const raw = new Uint8Array(glb);
      const packed = canGzip() ? await gzipBytes(raw) : null;
      const html = interactive3dHtml({
        title: `${typologyName(params.typology)} · ${structureLabel(params.structure)}`,
        subtitle:
          params.lat !== null && params.lng !== null
            ? `Site ${params.lat.toFixed(5)}, ${params.lng.toFixed(5)}`
            : undefined,
        glbBase64: bytesToBase64(packed ?? raw),
        gzipped: !!packed,
        liveUrl: window.location.href,
      });
      deliverBlob(new Blob([html], { type: "text/html" }), `${fileBase}-3d.html`);
      setSimMsg(
        `Saved the interactive 3D page (${(html.length / 1e6).toFixed(1)} MB${
          packed ? `; model compressed from ${(raw.length / 1e6).toFixed(1)} MB` : ""
        }). Open it in any browser; share it like any file.`,
      );
    } catch (err) {
      setSimMsg(`The 3D page could not be made: ${(err as Error)?.message ?? "export failed"}`);
    } finally {
      setBusy3d(false);
    }
  }, [fileBase, params]);

  const saveUsdz = useCallback(async () => {
    setBusy3d(true);
    setSimMsg(null);
    try {
      const usdz = await withOriginAtFloor((root) => new USDZExporter().parseAsync(root));
      deliverBlob(new Blob([usdz as BlobPart], { type: "model/vnd.usdz+zip" }), `${fileBase}.usdz`);
      setSimMsg("Saved the AR file. On an iPhone or iPad, open it from Files to place it in AR.");
    } catch (err) {
      setSimMsg(`The AR file could not be made: ${(err as Error)?.message ?? "export failed"}`);
    } finally {
      setBusy3d(false);
    }
  }, [fileBase]);

  const [dxfState, setDxfState] = useState<"idle" | "busy" | "done">("idle");
  const [codeTallyMsg, setCodeTallyMsg] = useState<string | null>(null);
  const drawingInput = useCallback(() => {
    const e = eng.current;
    if (!e?.built || !e.plan) return null;
    const h = e.built;
    return {
      title: `${typologyName(params.typology)} · ${structureLabel(params.structure)}${
        h.levels > 1 ? " (stacked two high)" : ""
      }`,
      place:
        params.lat !== null && params.lng !== null
          ? `${params.lat.toFixed(6)}, ${params.lng.toFixed(6)}`
          : null,
      issued: new Date().toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }),
      structure: h.structure,
      lengthM: h.lengthM,
      widthM: h.widthM,
      heightM: h.heightM,
      levels: h.levels,
      units: h.units,
      rooms: h.rooms,
      outlines: h.outlines,
      drawing: h.drawing,
      style: h.style,
      foundation: e.plan,
      dropM: e.dropM,
      plot: params.plot,
    };
  }, [params]);
  const saveDxf = useCallback(async () => {
    const input = drawingInput();
    if (!input) return;
    setDxfState("busy");
    setFileError(null);
    try {
      const { buildDrawingDxf, codeChecks, codeTally } =
        await import("@/lib/dxf-architectural-drawings");
      const dxf = buildDrawingDxf(input);
      const t = codeTally(codeChecks(input));
      deliverBlob(new Blob([dxf], { type: "application/dxf" }), `${fileBase}-drawings.dxf`);
      setCodeTallyMsg(
        `Indicative National Building Code 2024 checks: ${t.meets} meet, ${t.below} below, ${t.notAssessed} not assessed (details on sheet A-602).`,
      );
      setDxfState("done");
    } catch (err) {
      setDxfState("idle");
      setFileError(
        `The CAD drawings could not be made: ${(err as Error)?.message ?? "unknown error"}`,
      );
    }
  }, [drawingInput, fileBase]);
  const [briefState, setBriefState] = useState<"idle" | "done">("idle");
  const saveBrief = useCallback(async () => {
    const input = drawingInput();
    if (!input) return;
    setFileError(null);
    try {
      const { architectBrief } = await import("@/lib/dxf-architectural-drawings");
      const brief = architectBrief(input);
      deliverBlob(
        new Blob([brief.replace(/\n/g, "\r\n")], { type: "text/plain" }),
        `${fileBase}-architect-brief.txt`,
      );
      setBriefState("done");
    } catch (err) {
      setFileError(`The brief could not be made: ${(err as Error)?.message ?? "unknown error"}`);
    }
  }, [drawingInput, fileBase]);

  const savePack = useCallback(async () => {
    const e = eng.current;
    if (!e?.built || !e.plan) return;
    setPackState("busy");
    setFileError(null);
    try {
      const views = captureViews(e);
      const cost = await costSummary(params, e.built);
      const h = e.built;
      const title = `${typologyName(params.typology)} · ${structureLabel(params.structure)}${
        h.levels > 1 ? " (stacked two high)" : ""
      }`;
      const liveUrl = window.location.href;
      const qrDataUrl = await import("qrcode")
        .then((m) => m.toDataURL(liveUrl, { margin: 1, width: 320 }))
        .catch(() => null);
      downloadSitePackPdf({
        title,
        liveUrl,
        qrDataUrl,
        place:
          params.lat !== null && params.lng !== null
            ? `${params.lat.toFixed(6)}, ${params.lng.toFixed(6)}`
            : null,
        views,
        house: h,
        foundation: e.plan,
        ground: siteDisclaimer(e.terrain),
        cost,
        inspiration:
          style && style.source !== "default"
            ? {
                lines: describeStyle(style),
                notes: style.notes,
                thumb: loadInspiration()?.thumb ?? null,
              }
            : null,
        drawings: {
          structure: h.structure,
          lengthM: h.lengthM,
          widthM: h.widthM,
          heightM: h.heightM,
          levels: h.levels,
          units: h.units,
          rooms: h.rooms,
          outlines: h.outlines,
          drawing: h.drawing,
          style: h.style,
          foundation: e.plan,
          dropM: e.dropM,
        },
        notes: [
          "Check the county's building lines, plot coverage and approval rules before fixing the position.",
          "Get the boundary beacons confirmed by a licensed surveyor; the view is not placed on a surveyed boundary.",
          "Ask an architect to turn this massing into approved drawings, and a quantity surveyor to price the final design.",
          "Terrain comes from a 30–90 m public grid; a site level survey shows the real fall, ditches and rock.",
        ],
      });
      setPackState("done");
    } catch (err) {
      setPackState("error");
      setFileError(
        `The site pack could not be made: ${(err as Error)?.message ?? "unknown error"}`,
      );
    }
  }, [params, style]);

  const disclaimer = `${siteDisclaimer(terrain)}${
    contextTerrain && relief > 1
      ? ` Surrounding hills shown with relief exaggerated ×${relief}.`
      : ""
  }`;
  const isContainer = params.structure !== "masonry_stone";
  const h = info?.house;

  return (
    <div className="flex flex-col gap-4" data-testid="model-lab-site-mode">
      <div className="relative h-[60vh] min-h-[320px] overflow-hidden rounded-2xl border border-white/10 bg-black/20">
        <div ref={hostRef} className="h-full w-full" />
        {!touring && (
          <ViewerGuide
            id="site-viewer"
            title="Moving around your house"
            buttonClassName="left-2 bottom-3"
            steps={[
              ["Turn the view", "Drag with one finger (or the mouse)."],
              ["Zoom", "Pinch or scroll. Plan view looks straight down with the roof off."],
              ["Slide the view", "Drag with two fingers (right-drag on a computer)."],
              ["Walk inside", "Choose Walk, then use the arrow pad, or Go to a room to jump in."],
              ["See inside", "See inside lifts the roof so you can look into the rooms."],
              [
                "Film and pictures",
                "Film tour plays a short film; Save HD picture keeps the view.",
              ],
              [
                "Surroundings",
                "Switch the neighbourhood between the photo and model style, to match your design.",
              ],
            ]}
          />
        )}
        {touring && (
          <>
            <div className="pointer-events-none absolute inset-x-0 top-0 h-[9%] bg-black" />
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[9%] bg-black" />
          </>
        )}
        {webglError && (
          <p className="absolute inset-0 flex items-center justify-center p-4 text-sm">
            WebGL is unavailable in this browser: {webglError}
          </p>
        )}
        <div className="pointer-events-none absolute left-2 right-2 top-2 rounded-lg bg-background/85 px-3 py-2 text-xs">
          <p className="font-semibold" data-testid="site-schematic-label">
            {SCHEMATIC_LABEL}
          </p>
          <p data-testid="site-disclaimer">
            {disclaimer}
            {imagery === "loading"
              ? " Loading satellite ground…"
              : imagery
                ? " Ground: Esri World Imagery draped on the terrain."
                : params.lat !== null
                  ? " Satellite imagery did not load, so the ground is plain."
                  : ""}
          </p>
        </div>
        {mode === "walk" && (
          <div
            className="absolute bottom-3 right-3 grid grid-cols-3 gap-1.5"
            role="group"
            aria-label="Walk controls"
            data-testid="site-walk-pad"
          >
            {(
              [
                ["Turn left", "↺", touchTurn, -1],
                ["Forward", "↑", touchMove, 1],
                ["Turn right", "↻", touchTurn, 1],
                ["Step left", "←", touchSide, -1],
                ["Back", "↓", touchMove, -1],
                ["Step right", "→", touchSide, 1],
              ] as const
            ).map(([label, glyph, ref, v]) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={label}
                className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-background/90 text-lg font-semibold shadow touch-none"
                onPointerDown={(ev) => {
                  ev.preventDefault();
                  ref.current = v;
                }}
                onPointerUp={() => (ref.current = 0)}
                onPointerLeave={() => (ref.current = 0)}
                onPointerCancel={() => (ref.current = 0)}
                onContextMenu={(ev) => ev.preventDefault()}
              >
                {glyph}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2" data-testid="site-view-controls">
        <KitButton size="sm" onClick={() => setMode(mode === "walk" ? "orbit" : "walk")}>
          {mode === "walk" ? "Exit walk mode" : "Walk around"}
        </KitButton>
        <KitButton
          size="sm"
          variant={seeInside ? "primary" : "secondary"}
          aria-pressed={seeInside}
          onClick={() => setSeeInside((v) => !v)}
          data-testid="site-see-inside"
        >
          {seeInside ? "Put the roof back" : "See inside"}
        </KitButton>
        <KitButton
          size="sm"
          variant="secondary"
          data-testid="site-plan-view"
          onClick={() => {
            setCinematic(false);
            setMode("orbit");
            setSeeInside(true);
            // After the mode switch has framed the usual view, look straight down.
            setTimeout(() => {
              const e = eng.current;
              if (!e) return;
              const size = e.built ? Math.max(e.built.lengthM, e.built.widthM, 8) : 12;
              e.controls.target.set(0, e.floorY, 0);
              e.camera.position.set(0, e.floorY + size * 1.35 + 4, 0.01);
              e.controls.update();
            }, 0);
          }}
        >
          Plan view
        </KitButton>
        {info && info.house.rooms.some((r) => r.level === 0) && (
          <label className="flex items-center gap-2 text-xs">
            <span className="sr-only sm:not-sr-only">Go to</span>
            <select
              className="min-h-9 rounded-full border border-border bg-background px-3 text-xs"
              aria-label="Go to a room"
              data-testid="site-go-to-room"
              value=""
              onChange={(ev) => {
                const room = info.house.rooms.filter((r) => r.level === 0)[Number(ev.target.value)];
                if (!room) return;
                const w = room.x1 - room.x0;
                const d = room.z1 - room.z0;
                // Stand near one end of the room, looking along its length.
                const along = w >= d;
                const jump = along
                  ? {
                      x: room.x0 + Math.min(0.9, w / 4),
                      z: (room.z0 + room.z1) / 2,
                      yaw: -Math.PI / 2,
                    }
                  : { x: (room.x0 + room.x1) / 2, z: room.z1 - Math.min(0.9, d / 4), yaw: 0 };
                setCinematic(false);
                setSeeInside(false);
                const e = eng.current;
                if (mode === "walk" && e) {
                  e.camera.position.set(jump.x, e.floorY + 0.12 + EYE_M, jump.z);
                  e.yaw = jump.yaw;
                  e.pitch = 0;
                } else {
                  jumpRef.current = jump;
                  setMode("walk");
                }
              }}
            >
              <option value="">a room…</option>
              {info.house.rooms
                .filter((r) => r.level === 0)
                .map((r, i) => (
                  <option key={`${r.name}-${i}`} value={i}>
                    {r.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {!reduced && (
          <KitButton
            size="sm"
            variant={cinematic ? "primary" : "secondary"}
            aria-pressed={cinematic}
            onClick={() => {
              setMode("orbit");
              setCinematic((v) => !v);
            }}
          >
            {cinematic ? "Stop fly-around" : "Fly around"}
          </KitButton>
        )}
        {!reduced && (
          <KitButton
            size="sm"
            variant={touring ? "primary" : "secondary"}
            aria-pressed={touring}
            data-testid="site-film-tour"
            onClick={() => (touring ? stopTour() : startTour())}
            disabled={!info}
          >
            {touring ? "Stop the film" : `Film tour (${isContainer ? 28 : 35} s)`}
          </KitButton>
        )}
        <KitButton
          size="sm"
          variant="secondary"
          data-testid="site-golden-hour"
          onClick={() => setHour(17.4)}
        >
          Golden hour
        </KitButton>
        <KitButton
          size="sm"
          variant={ctxStyle === "model" ? "primary" : "secondary"}
          aria-pressed={ctxStyle === "model"}
          data-testid="site-context-style"
          onClick={() => setCtxStyle((v) => (v === "model" ? "real" : "model"))}
        >
          {ctxStyle === "model" ? "Surroundings: model style" : "Surroundings: as photographed"}
        </KitButton>
        <label className="inline-flex items-center gap-1.5 text-xs">
          <span>Surrounding hills</span>
          <select
            value={relief}
            onChange={(ev) => setRelief(Number(ev.target.value))}
            disabled={!contextTerrain}
            data-testid="site-relief"
            className="min-h-9 rounded-lg border border-white/15 bg-background px-2"
          >
            <option value={1}>True scale</option>
            <option value={1.5}>Relief ×1.5</option>
            <option value={2}>Relief ×2</option>
            <option value={3}>Relief ×3</option>
          </select>
        </label>
        <KitButton
          size="sm"
          variant="secondary"
          data-testid="site-hd-picture"
          onClick={() => saveHdPicture("jpeg")}
          disabled={hdState === "busy" || inVr}
        >
          {hdState === "busy" ? "Making the picture…" : "Save HD picture"}
        </KitButton>
        <KitButton
          size="sm"
          variant="secondary"
          data-testid="site-hd-picture-compact"
          onClick={() => saveHdPicture("webp")}
          disabled={hdState === "busy" || inVr}
          title="Same picture as WebP: usually around half the file size, for WhatsApp, web and email"
        >
          Compact picture (WebP)
        </KitButton>
        {vrSupported && (
          <KitButton size="sm" onClick={() => void enterVr()} disabled={inVr}>
            Enter VR
          </KitButton>
        )}
        {arSupported && (
          <>
            <KitButton
              size="sm"
              data-testid="site-ar-table"
              onClick={() => void enterAr("ar-table")}
              disabled={inVr}
            >
              AR on a table
            </KitButton>
            <KitButton
              size="sm"
              variant="secondary"
              data-testid="site-ar-full"
              onClick={() => void enterAr("ar-full")}
              disabled={inVr}
            >
              AR full size
            </KitButton>
          </>
        )}
        {arError && (
          <p role="alert" className="w-full text-xs text-destructive">
            {arError}
          </p>
        )}
        {/* Over the camera image during phone AR (dom-overlay). */}
        <div ref={arOverlay} className={arState ? "" : "hidden"}>
          {arState && (
            <div className="fixed inset-x-3 bottom-6 z-50 rounded-2xl bg-black/70 p-3 text-sm text-white">
              <p data-testid="site-ar-hint">{arState.hint}</p>
              <p className="mt-1 text-xs opacity-80">
                {arState.mode === "ar-table" ? `Scale ${scaleLabel(arState.scale)}` : "Full size"} ·
                Visualisation only, not a survey or boundary.
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  className="min-h-10 rounded-full bg-white/20 px-3"
                  onClick={() => arStage.current?.rotate(45)}
                >
                  Turn 45°
                </button>
                <button
                  type="button"
                  className="min-h-10 rounded-full bg-white/20 px-3"
                  onClick={() => arStage.current?.replace()}
                >
                  Move
                </button>
                <button
                  type="button"
                  className="min-h-10 rounded-full bg-white px-3 text-black"
                  onClick={() => arStage.current?.end()}
                >
                  Exit AR
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <label className="flex min-h-11 items-center gap-3 text-sm" data-testid="site-hq">
        <input
          type="checkbox"
          className="h-5 w-5 accent-primary"
          checked={hq}
          onChange={(ev) => {
            // A choice made by hand is kept; only the pixel density may still drop.
            if (eng.current) eng.current.hqChosen = true;
            setHq(ev.target.checked);
            setHqNote(null);
          }}
        />
        <span>
          Best picture
          <span className="block text-xs text-muted-foreground">
            Soft shadows where walls, floors and furniture meet, glowing lamps at night and smooth
            edges. Turn off if the view feels slow on your phone.
          </span>
          {hqNote && (
            <span className="block text-xs text-muted-foreground" data-testid="site-hq-note">
              {hqNote}
            </span>
          )}
        </span>
      </label>

      {isContainer && h && (h.units > 1 || stacked) && (
        <label className="flex min-h-11 items-center gap-3 text-sm" data-testid="site-stack">
          <input
            type="checkbox"
            className="h-5 w-5 accent-primary"
            checked={stacked}
            onChange={(ev) => setStacked(ev.target.checked)}
          />
          <span>
            Stack the containers two high
            <span className="block text-xs text-muted-foreground">
              Uses about half the ground and adds an outside stair. Needs stronger footings and
              locked connections.
            </span>
          </span>
        </label>
      )}

      {h && info && (
        <section
          aria-label="This house on this ground"
          className="grid gap-3 rounded-2xl border border-white/10 bg-black/10 p-4 text-sm sm:grid-cols-2"
          data-testid="site-house-facts"
        >
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Size
            </h2>
            <ul className="mt-1 space-y-0.5">
              <li>
                Footprint {h.lengthM.toFixed(1)} × {h.widthM.toFixed(1)} m (
                {(h.lengthM * h.widthM).toFixed(0)} m² of ground)
              </li>
              <li>
                Floor area about {h.floorAreaM2} m²
                {h.levels > 1 ? ` on ${h.levels} levels` : ""}
              </li>
              {h.units > 0 && <li>{h.units} container units</li>}
              <li>{h.bedrooms ? `${h.bedrooms} bedrooms` : "Open-plan bedsitter"}</li>
            </ul>
            <details className="mt-2">
              <summary className="cursor-pointer text-xs font-semibold">Rooms</summary>
              <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                {h.rooms
                  .filter((r) => r.name !== "Outside stair")
                  .map((r, i) => (
                    <li key={i}>
                      {r.name}
                      {h.levels > 1 ? (r.level ? " (upper)" : " (ground)") : ""}:{" "}
                      {(r.x1 - r.x0).toFixed(1)} × {(r.z1 - r.z0).toFixed(1)} m
                    </li>
                  ))}
              </ul>
            </details>
          </div>
          <div data-testid="site-foundation">
            <h2 className="text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
              Suggested foundation
            </h2>
            <p className="mt-1 font-semibold">{info.plan.name}</p>
            <p className="text-xs">{info.plan.summary}</p>
            <p className="mt-1 text-xs text-muted-foreground">{info.plan.why}</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
              {info.plan.checks.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <InspirationPanel value={style} onApply={setStyle} testId="site-inspiration" />

      <div className="flex flex-wrap items-center gap-2" data-testid="site-files">
        <KitButton
          size="sm"
          variant="primary"
          onClick={() => void savePack()}
          disabled={packState === "busy" || !info}
          data-testid="site-pack-pdf"
        >
          {packState === "busy" ? "Making the PDF…" : "Download site pack (PDF)"}
        </KitButton>
        <KitButton
          size="sm"
          onClick={() => void saveDxf()}
          disabled={dxfState === "busy" || !info}
          data-testid="site-dxf"
        >
          {dxfState === "busy" ? "Drawing…" : "Editable CAD drawings (DXF)"}
        </KitButton>
        <KitButton
          size="sm"
          onClick={() => void saveGlb()}
          disabled={glbState === "busy" || !info}
          data-testid="site-glb"
        >
          {glbState === "busy" ? "Saving…" : "Save 3D model (GLB)"}
        </KitButton>
        {platform === "ios" && (
          <KitButton size="sm" onClick={() => void prepareQuickLook()}>
            Prepare AR (iPhone)
          </KitButton>
        )}
        {usdzUrl && (
          <a rel="ar" href={usdzUrl} className="underline" data-testid="site-quicklook">
            <img
              alt=""
              width={1}
              height={1}
              src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E"
            />
            View in AR (Quick Look)
          </a>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        The site pack has three views, a measured floor plan, the foundation suggestion and the cost
        from the price database. The GLB opens in Windows 3D Viewer, Blender, SketchUp or online GLB
        viewers. The DXF is the same drawing set as editable CAD (plan, roof,
        {params.plot ? " site plan on your plot," : ""} four elevations, sections, foundation plan,
        schedules, quantities, indicative building code checks and a review sheet for your
        architect, on named layers) for AutoCAD, BricsCAD, LibreCAD, QCAD or FreeCAD: a concept
        draft for your architect, not approved plans.
        {params.plot
          ? ""
          : " Open this house from Plot Planner to add a site plan with the gaps to your plot edges."}
      </p>
      <div
        className="rounded-md border border-border p-3 text-xs"
        data-testid="site-architect-handoff"
      >
        <p className="font-medium">Ask an architect to review it</p>
        <p className="mt-1 text-muted-foreground">
          Send the DXF with the brief: it lists what the drawings show, the items the code checks
          flag, and what they leave to a surveyor, engineer and the county. Sheet A-603 has a
          checklist and space for the architect&apos;s sign-off.
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <KitButton
            size="sm"
            onClick={() => void saveBrief()}
            disabled={!info}
            data-testid="site-architect-brief"
          >
            Brief for an architect (text)
          </KitButton>
          <Link
            to="/connections"
            search={{ category: "architect" }}
            className="underline"
            data-testid="site-find-architect"
          >
            Find an architect in Connections
          </Link>
        </div>
        {briefState === "done" && (
          <p role="status" className="mt-2" data-testid="site-architect-brief-done">
            Brief saved. Send it with the .dxf file to the architect you choose.
          </p>
        )}
      </div>
      {dxfState === "done" && (
        <p role="status" className="text-xs" data-testid="site-dxf-done">
          CAD drawings saved. Open the .dxf in any CAD program; every sheet is marked as a concept
          draft for review by a registered architect.
          {codeTallyMsg ? ` ${codeTallyMsg}` : ""}
        </p>
      )}
      {packState === "done" && (
        <p role="status" className="text-xs">
          Site pack ready. If it did not save on its own, tap Save on the card that appeared.
        </p>
      )}
      {fileError && <p className="text-xs text-destructive">{fileError}</p>}

      {mode === "walk" && (
        <p className="text-xs text-muted-foreground">
          {coarse
            ? "Drag to look; hold the arrows to walk, step or turn. Use Go to a room to stand inside any room."
            : "Click the view to capture the pointer, look with the mouse, move with W A S D or the on-screen arrows. Press Esc to release. Use Go to a room to stand inside any room."}{" "}
          Eye height 1.6 m.
        </p>
      )}
      {vrError && <p className="text-xs text-destructive">{vrError}</p>}

      <section aria-label="Sun study" className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col text-xs">
          Date
          <input
            type="date"
            className="min-h-11 rounded-lg border border-white/15 bg-background px-2"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </label>
        <label className="flex min-w-[220px] flex-1 flex-col text-xs">
          Time (EAT, UTC+3): {String(Math.floor(hour)).padStart(2, "0")}:
          {String(Math.round((hour % 1) * 60)).padStart(2, "0")}
          <input
            type="range"
            min={6}
            max={19}
            step={0.25}
            value={hour}
            onChange={(e) => setHour(Number(e.target.value))}
            className="min-h-11"
          />
        </label>
        {sun && (
          <p className="font-mono text-xs" data-testid="site-sun">
            Sun azimuth {sun.az.toFixed(1)}°, elevation {sun.el.toFixed(1)}°
            {sun.el <= 0 ? " (below horizon)" : ""} — computed locally (NOAA).
          </p>
        )}
      </section>

      <LightingPanel
        value={lighting}
        onChange={setLighting}
        night={sun ? sun.el < 4 : false}
        counts={rigCounts}
      />

      <PhotorealPanel
        phone={coarse}
        job={photoJob}
        message={photoMsg}
        onRender={(o) => void makePhotoreal(o)}
        onCancel={() => filmAbort.current?.abort()}
      />

      <MaterialStudio />

      <SimulationPanel
        seconds={isContainer ? 28 : 35}
        phone={coarse}
        job={filmJob}
        busy3d={busy3d}
        message={simMsg}
        onFilm={(p) => void makeFilm(p)}
        onRecordFallback={() => void recordFilmFallback()}
        onCancel={() => filmAbort.current?.abort()}
        onInteractive={() => void saveInteractive()}
        onGlb={() => void saveGlb()}
        onUsdz={() => void saveUsdz()}
      />

      <details className="text-sm" data-testid="site-diagnostics">
        <summary className="cursor-pointer text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          Diagnostics
        </summary>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-xs">
          <dt>Structure</dt>
          <dd>
            {structureLabel(params.structure)} ({params.typology})
          </dd>
          <dt>Ground</dt>
          <dd>
            {terrain === null
              ? "loading"
              : terrain.kind === "terrain"
                ? `${terrain.dataset}, 10×10 grid over ~200 m, relief ${terrain.reliefM.toFixed(1)} m`
                : "flat plane (no terrain)"}
          </dd>
          <dt>Imagery</dt>
          <dd>
            {imagery === "loading"
              ? "loading"
              : imagery
                ? `Esri World Imagery z${imagery.zoom}`
                : "not loaded"}
          </dd>
          <dt>Surroundings</dt>
          <dd data-testid="site-context">
            {contextTerrain
              ? `${CONTEXT_SPAN_M / 1000} km of terrain, ${Math.round(contextTerrain.reliefM)} m from lowest to highest point${
                  relief > 1 ? ` (shown with relief ×${relief}, exaggerated)` : ""
                }. ${CONTEXT_CREDIT}`
              : "not loaded (flat apron shown beyond the plot)"}
          </dd>
          <dt>Neighbours</dt>
          <dd data-testid="site-neighbours">
            {nearby === null
              ? "loading"
              : neighbourCount
                ? `${neighbourCount} buildings from OpenStreetMap (as mapped; heights estimated where not recorded)`
                : "none mapped nearby in OpenStreetMap"}
          </dd>
          <dt>Models</dt>
          <dd data-testid="site-credits">{REAL_FURNITURE_CREDITS}</dd>
          <dt>Foundation</dt>
          <dd>
            {info ? `${info.plan.kind}, floor ${info.plan.clearanceM} m above high ground` : "—"}
          </dd>
          <dt>VR</dt>
          <dd>{vrSupported === null ? "checking" : vrSupported ? "supported" : "not supported"}</dd>
          <dt>Quick Look</dt>
          <dd>
            {usdzUrl
              ? "USDZ generated"
              : `${QUICK_LOOK_UNAVAILABLE_MESSAGE} (QUICK_LOOK_UNAVAILABLE)`}
          </dd>
          <dt>Platform</dt>
          <dd>{platform}</dd>
        </dl>
      </details>
    </div>
  );
}

/* ------------------------------------------------------------------ helpers */

function insideHouse(e: Engine, x: number, z: number) {
  const h = e.built;
  if (!h) return false;
  return h.groundRects.some((r) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
}

/** Orbit camera framed on the house; `low` gives a lower, wider cinematic angle. */
/** The film tour's view of the site: footprint, floor and ground. */
function tourSiteOf(e: Engine, h: SiteHouse): TourSite {
  return {
    lengthM: h.lengthM,
    widthM: h.widthM,
    heightM: h.heightM,
    floorY: e.floorY,
    doorX: h.drawing?.doorX ?? null,
    groundAt: (x, z) => (e.terrain ? heightAt(e.terrain, x, z) : 0),
  };
}

function frameOrbit(e: Engine, low = false) {
  const h = e.built;
  const size = h ? Math.max(h.lengthM, h.widthM, 8) : 12;
  const d = size * (low ? 1.9 : 1.55) + 6;
  e.controls.target.set(0, e.floorY + (h ? Math.min(2, h.heightM / 2) : 1.2), 0);
  e.camera.position.set(d * 0.7, e.floorY + d * (low ? 0.22 : 0.42), d * 0.85);
  e.controls.update();
}

function buildGround(t: SiteTerrain, imagery: Imagery, renderer: THREE.WebGLRenderer): THREE.Group {
  const group = new THREE.Group();
  group.name = "site-ground";
  const map = imagery ? new THREE.CanvasTexture(imagery.canvas) : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
  const apronColor = imagery ? imagery.tint : 0x7c8466;
  if (t.kind === "terrain") {
    // Resample the 10×10 grid onto a finer mesh so the imagery drapes smoothly.
    const seg = 80;
    const geo = new THREE.PlaneGeometry(t.spanM, t.spanM, seg, seg);
    geo.rotateX(-Math.PI / 2); // row 0 → north (−Z)
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(t, pos.getX(i), pos.getZ(i)));
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial(
        map ? { map, roughness: 1 } : { color: 0x6b7a4f, roughness: 0.97 },
      ),
    );
    mesh.receiveShadow = true;
    mesh.name = "terrain";
    group.add(mesh);
    const minH = Math.min(...t.heights.flat());
    const apron = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: apronColor, roughness: 1 }),
    );
    apron.position.y = minH - 0.3;
    apron.receiveShadow = true;
    apron.name = "apron";
    group.add(apron);
  } else {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 2400).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: apronColor, roughness: 0.98 }),
    );
    mesh.receiveShadow = true;
    group.add(mesh);
    if (map) {
      const sat = new THREE.Mesh(
        new THREE.PlaneGeometry(SITE_SPAN_M, SITE_SPAN_M).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ map, roughness: 1 }),
      );
      sat.position.y = 0.01;
      sat.receiveShadow = true;
      group.add(sat);
    }
  }
  return group;
}

/**
 * The surrounding land as one draped mesh. Inside the plot square it sinks
 * below the plot's own ground (which is drawn there), and it meets it with a
 * smooth blend at the edge.
 */
function buildContextGround(
  plot: SiteTerrain,
  ct: ContextTerrain,
  relief: number,
  imagery: Imagery,
  renderer: THREE.WebGLRenderer,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "site-context";
  const ground = groundAtFactory(plot, ct, relief);
  const inner = plot.kind === "terrain" ? plot.spanM / 2 : SITE_SPAN_M / 2;
  const seg = 192;
  const geo = new THREE.PlaneGeometry(ct.spanM, ct.spanM, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const inside = Math.max(Math.abs(x), Math.abs(z)) < inner - 1;
    pos.setY(i, ground(x, z) - (inside ? 4 : 0.05));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  const map = imagery ? new THREE.CanvasTexture(imagery.canvas) : null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial(
      map ? { map, roughness: 1 } : { color: 0x6f7c55, roughness: 0.97 },
    ),
  );
  mesh.receiveShadow = true;
  mesh.name = "context-terrain";
  group.add(mesh);
  return group;
}

/** Three stills for the PDF: 3/4 view, eye-level view, and a cut-away plan from above. */
/**
 * Render the current camera view off-screen at a fixed large size, with the
 * finishing effects and the film grade, and the sharpest sun shadows.
 */
function renderStill(e: Engine, phone: boolean, format: "jpeg" | "webp" = "jpeg"): Blob {
  const { renderer, camera } = e;
  const gl = renderer.getContext();
  const limit = Math.min(
    renderer.capabilities.maxTextureSize,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
  );
  let W = phone ? 2560 : 3840;
  let H = phone ? 1440 : 2160;
  if (W > limit) {
    H = Math.floor((H * limit) / W);
    W = limit;
  }
  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevAspect = camera.aspect;
  const prevShadow = e.sun.shadow.mapSize.x;
  const fin = e.finisher;
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  camera.updateProjectionMatrix();
  fin?.setSize(W, H, 1);
  if (prevShadow < 4096) {
    e.sun.shadow.mapSize.set(4096, 4096);
    e.sun.shadow.map?.dispose();
    e.sun.shadow.map = null;
  }
  let dataUrl = "";
  try {
    if (fin && !renderer.xr.isPresenting) fin.render(camera);
    else renderer.render(e.scene, camera);
    dataUrl =
      format === "webp"
        ? renderer.domElement.toDataURL("image/webp", 0.9)
        : renderer.domElement.toDataURL("image/jpeg", 0.92);
    // Browsers without WebP encoding return PNG: use a JPEG instead.
    if (format === "webp" && !dataUrl.startsWith("data:image/webp"))
      dataUrl = renderer.domElement.toDataURL("image/jpeg", 0.88);
  } finally {
    renderer.setPixelRatio(prevRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.aspect = prevAspect;
    camera.updateProjectionMatrix();
    fin?.setSize(prevSize.x, prevSize.y, prevRatio);
    if (prevShadow < 4096) {
      e.sun.shadow.mapSize.set(prevShadow, prevShadow);
      e.sun.shadow.map?.dispose();
      e.sun.shadow.map = null;
    }
  }
  const bin = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: dataUrl.slice(5, dataUrl.indexOf(";")) || "image/jpeg" });
}

function captureViews(e: Engine): SitePackView[] {
  const { renderer, scene } = e;
  if (renderer.xr.isPresenting) return [];
  const h = e.built;
  const W = 1600;
  const H = 1000;
  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  const fin = e.hq ? e.finisher : null;
  fin?.setSize(W, H, 1);
  // The stills are all taken from outside, so they use the sky light.
  const prevEnv = scene.environment;
  const prevEnvI = scene.environmentIntensity;
  if (e.skyEnv) {
    scene.environment = e.skyEnv;
    if (prevEnvI > 0.1) scene.environmentIntensity = ENV_DAY_SKY;
  }
  const out: SitePackView[] = [];
  const shot = (cam: THREE.Camera, label: string) => {
    // Ambient occlusion assumes a perspective camera, so the plan uses the plain renderer.
    if (fin && cam instanceof THREE.PerspectiveCamera) fin.render(cam);
    else renderer.render(scene, cam);
    out.push({
      label,
      dataUrl: renderer.domElement.toDataURL("image/jpeg", 0.88),
      widthPx: W,
      heightPx: H,
    });
  };
  try {
    const size = h ? Math.max(h.lengthM, h.widthM, 8) : 12;
    const fy = e.floorY;
    const cam = new THREE.PerspectiveCamera(40, W / H, 0.1, 3000);
    const d = size * 1.7 + 6;
    cam.position.set(d * 0.72, fy + d * 0.38, d * 0.82);
    cam.lookAt(0, fy + 1.5, 0);
    shot(cam, "Three-quarter view from the south-east, on the terrain and satellite ground.");

    const eye = new THREE.PerspectiveCamera(55, W / H, 0.05, 3000);
    const ez = (h?.widthM ?? 10) / 2 + Math.max(8, size * 0.6);
    const ground = e.terrain ? heightAt(e.terrain, -size * 0.3, ez) : 0;
    eye.position.set(-size * 0.3, ground + EYE_M, ez);
    eye.lookAt(0, fy + 1.6, 0);
    shot(eye, "Eye-level view from the front, as you would see it standing on the plot.");

    const hidden = h ? h.cutaway.filter((o) => o.visible) : [];
    hidden.forEach((o) => (o.visible = false));
    const half = size * 0.62 + 2;
    const top = new THREE.OrthographicCamera(
      (-half * W) / H,
      (half * W) / H,
      half,
      -half,
      0.1,
      500,
    );
    top.position.set(0, fy + 120, 0.001);
    top.up.set(0, 0, -1);
    top.lookAt(0, fy, 0);
    shot(top, "Plan from above with the roof removed (north at the top).");
    hidden.forEach((o) => (o.visible = true));
  } finally {
    renderer.setPixelRatio(prevRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    fin?.setSize(prevSize.x, prevSize.y, prevRatio);
    scene.environment = prevEnv;
    scene.environmentIntensity = prevEnvI;
  }
  return out;
}

async function costSummary(
  p: SiteParams,
  h: SiteHouse,
): Promise<{ headline: string; detail: string[] }> {
  const found = p.lat !== null && p.lng !== null ? countyForPoint(p.lat, p.lng) : null;
  const county =
    found && Object.values(KENYA_COUNTY_FACTS).some((c) => c.name === found.name)
      ? found.name
      : undefined;
  const finish = DEFAULT_BUILD_SELECTION.finish;
  const detail = [
    `Finish: ${finish}. Prices: ${county ? `${county} where recorded, national otherwise` : "national"}.`,
    "Covers the house only: not the land, approvals, water and power connections, boundary wall, or foundation upgrades for poor soil.",
  ];
  if (h.levels > 1)
    detail.push(
      "Stacking is not priced separately: stronger pads, the stair, structural connections and crane hire change the total.",
    );
  try {
    const r = await getBuildCost({
      data: { typology: p.typology, structure: p.structure, finish, county },
    });
    if (!r.lines.length)
      return {
        headline:
          "No bill of quantities exists yet for this house type and building system, so no cost is shown.",
        detail,
      };
    const c = r.costing;
    if (c.total == null)
      return {
        headline: `Only ${Math.round(c.pricedShare * 100)}% of the bill of quantities is priced, so no total is shown (HALISIA needs at least 90%).`,
        detail,
      };
    const scale =
      p.structure === "masonry_stone" && r.floorAreaM2 && h.floorAreaM2
        ? h.floorAreaM2 / r.floorAreaM2
        : 1;
    const total = c.total * scale;
    const high = c.totalHigh != null ? c.totalHigh * scale : null;
    if (scale !== 1)
      detail.unshift(
        `Scaled pro-rata from the ${r.floorAreaM2} m² template to about ${h.floorAreaM2} m².`,
      );
    detail.unshift(
      `${c.pricedLines} of ${c.totalLines} bill lines priced from observed supplier and labour prices.`,
    );
    return { headline: `Estimated build cost: ${comparisonTotalText(total, high, kes)}`, detail };
  } catch {
    return {
      headline: "The cost database could not be reached just now, so no cost is shown.",
      detail,
    };
  }
}
