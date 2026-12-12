import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { KitButton } from "@/components/halisia/ds/button";
import {
  browserTileFetcher,
  loadContextTerrain,
} from "@/components/halisia/model-lab/site/context-terrain";
import { heightAt, type SiteTerrain } from "@/components/halisia/model-lab/site/site-terrain";
import type { NeighbourhoodData } from "@/lib/neighbourhood-3d.functions";
import { tabletopScale } from "@/lib/neighbourhood-3d";
import { buildNeighbourhoodWorld, disposeObject, type GroundFn } from "./open-scene";

type ViewMode = "orbit" | "walk";
type XrSupport = { vr: boolean; ar: boolean };

const EYE_M = 1.7;

/**
 * The open-data neighbourhood in three.js: orbit or walk on screen, walk in a
 * VR headset (WebXR), place a tabletop model in AR (WebXR on Android, Quick
 * Look on iPhone), and download it as GLB for Blender or other tools.
 */
export default function OpenNeighbourhoodViewer({
  lat,
  lng,
  radiusM,
  data,
}: {
  lat: number;
  lng: number;
  radiusM: number;
  data: NeighbourhoodData;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<{
    setMode: (m: ViewMode) => void;
    enterVR: () => Promise<void>;
    enterAR: () => Promise<void>;
    exportGlb: () => Promise<Blob>;
    exportUsdz: () => Promise<Blob>;
    press: (key: string, down: boolean) => void;
  } | null>(null);
  const [mode, setMode] = useState<ViewMode>("orbit");
  const [terrainState, setTerrainState] = useState<"loading" | "ok" | "flat">("loading");
  const [xr, setXr] = useState<XrSupport>({ vr: false, ar: false });
  const [inXr, setInXr] = useState<null | "vr" | "ar">(null);
  const [arPlaced, setArPlaced] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [usdzUrl, setUsdzUrl] = useState<string | null>(null);
  const isIOS =
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  useEffect(() => {
    const nav = navigator as Navigator & { xr?: XRSystem };
    if (!nav.xr) return;
    void Promise.all([
      nav.xr.isSessionSupported("immersive-vr").catch(() => false),
      nav.xr.isSessionSupported("immersive-ar").catch(() => false),
    ]).then(([vr, ar]) => setXr({ vr, ar }));
  }, []);

  useEffect(
    () => () => {
      if (usdzUrl) URL.revokeObjectURL(usdzUrl);
    },
    [usdzUrl],
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    const modeRef = { current: "orbit" as ViewMode };

    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = !coarse;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.xr.enabled = true;
    host.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = "none";

    const sky = new THREE.Color(0xbcd3e6);
    const scene = new THREE.Scene();
    scene.background = sky;
    scene.fog = new THREE.Fog(sky, radiusM * 1.6, radiusM * 4);

    const camera = new THREE.PerspectiveCamera(
      55,
      host.clientWidth / host.clientHeight,
      0.05,
      radiusM * 8,
    );
    const dolly = new THREE.Group();
    dolly.add(camera);
    scene.add(dolly);

    scene.add(new THREE.HemisphereLight(0xeaf2ff, 0x5b5040, 1.1));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
    sun.position.set(radiusM * 0.6, radiusM * 1.2, radiusM * 0.4);
    sun.castShadow = !coarse;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -radiusM;
    sc.right = radiusM;
    sc.top = radiusM;
    sc.bottom = -radiusM;
    sc.near = 1;
    sc.far = radiusM * 4;
    scene.add(sun);

    let ground: GroundFn = () => 0;
    let world: THREE.Group | null = null;
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 20;
    controls.maxDistance = radiusM * 3;

    const placeOrbitCamera = () => {
      dolly.position.set(0, 0, 0);
      dolly.rotation.set(0, 0, 0);
      const gy = ground(0, 0);
      camera.position.set(radiusM * 0.75, gy + radiusM * 0.7, radiusM * 0.95);
      controls.target.set(0, gy, 0);
      controls.update();
    };

    const buildWorld = (terrain: SiteTerrain | null) => {
      if (world) {
        scene.remove(world);
        disposeObject(world);
      }
      ground = terrain ? (x, z) => heightAt(terrain, x, z) : () => 0;
      world = buildNeighbourhoodWorld({
        origin: { lat, lng },
        radiusM,
        buildings: data.buildings,
        lines: data.infrastructure,
        ground,
      });
      scene.add(world);
    };
    buildWorld(null);
    placeOrbitCamera();

    // Real terrain, levelled so the centre is at height 0.
    void loadContextTerrain(lat, lng, 30, browserTileFetcher, radiusM * 2 + 240, 97)
      .then((c) => {
        if (disposed) return;
        if (!c) {
          setTerrainState("flat");
          return;
        }
        buildWorld({
          kind: "terrain",
          n: c.n,
          spanM: c.spanM,
          heights: c.heights,
          meanM: 0,
          reliefM: c.reliefM,
          dataset: "Terrain Tiles on AWS",
          resolution: "~30 m",
        });
        if (modeRef.current === "orbit") placeOrbitCamera();
        setTerrainState("ok");
      })
      .catch(() => !disposed && setTerrainState("flat"));

    // Walk mode: yaw/pitch from dragging, movement from keys or on-screen buttons.
    let yaw = 0;
    let pitch = 0;
    const keys = new Set<string>();
    const onKey = (e: KeyboardEvent, down: boolean) => {
      if (modeRef.current !== "walk") return;
      const k = e.key.toLowerCase();
      if (
        ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)
      ) {
        if (down) keys.add(k);
        else keys.delete(k);
        e.preventDefault();
      }
    };
    const kd = (e: KeyboardEvent) => onKey(e, true);
    const ku = (e: KeyboardEvent) => onKey(e, false);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    let dragging: { x: number; y: number } | null = null;
    const pd = (e: PointerEvent) => {
      if (modeRef.current !== "walk") return;
      dragging = { x: e.clientX, y: e.clientY };
    };
    const pm = (e: PointerEvent) => {
      if (!dragging || modeRef.current !== "walk") return;
      yaw -= (e.clientX - dragging.x) * 0.004;
      pitch = Math.max(-1.2, Math.min(1.2, pitch - (e.clientY - dragging.y) * 0.004));
      dragging = { x: e.clientX, y: e.clientY };
    };
    const pu = () => (dragging = null);
    renderer.domElement.addEventListener("pointerdown", pd);
    window.addEventListener("pointermove", pm);
    window.addEventListener("pointerup", pu);

    const setViewMode = (m: ViewMode) => {
      modeRef.current = m;
      keys.clear();
      if (m === "orbit") {
        controls.enabled = true;
        camera.rotation.set(0, 0, 0);
        placeOrbitCamera();
      } else {
        controls.enabled = false;
        // Start a little south of the centre, looking north at it.
        dolly.position.set(0, 0, 60);
        yaw = 0;
        pitch = -0.05;
        camera.position.set(0, 0, 0);
      }
    };

    // XR state.
    let hitSource: XRHitTestSource | null = null;
    let xrKind: null | "vr" | "ar" = null;
    let placed = false;
    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.06, 0.08, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x19c2a0 }),
    );
    reticle.matrixAutoUpdate = false;
    reticle.visible = false;
    scene.add(reticle);
    const controller = renderer.xr.getController(0);
    controller.addEventListener("select", () => {
      if (xrKind !== "ar" || !reticle.visible || !world) return;
      world.position.setFromMatrixPosition(reticle.matrix);
      world.position.y -= ground(0, 0) * world.scale.y;
      world.visible = true;
      placed = true;
      setArPlaced(true);
    });
    scene.add(controller);

    const onSessionEnd = () => {
      hitSource?.cancel();
      hitSource = null;
      xrKind = null;
      reticle.visible = false;
      scene.background = sky;
      scene.fog = new THREE.Fog(sky, radiusM * 1.6, radiusM * 4);
      if (world) {
        world.scale.setScalar(1);
        world.position.set(0, 0, 0);
        world.visible = true;
      }
      setInXr(null);
      setArPlaced(false);
      setViewMode(modeRef.current);
    };

    const enterVR = async () => {
      const nav = navigator as Navigator & { xr?: XRSystem };
      if (!nav.xr) throw new Error("This browser has no WebXR.");
      const session = await nav.xr.requestSession("immersive-vr", {
        optionalFeatures: ["local-floor", "bounded-floor"],
      });
      renderer.xr.setReferenceSpaceType("local-floor");
      await renderer.xr.setSession(session);
      xrKind = "vr";
      controls.enabled = false;
      dolly.position.set(0, ground(0, 60), 60);
      dolly.rotation.set(0, 0, 0);
      camera.position.set(0, 0, 0);
      camera.rotation.set(0, 0, 0);
      session.addEventListener("end", onSessionEnd, { once: true });
      setInXr("vr");
    };

    const enterAR = async () => {
      const nav = navigator as Navigator & { xr?: XRSystem };
      if (!nav.xr) throw new Error("This browser has no WebXR.");
      const init: XRSessionInit = {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["dom-overlay", "local-floor"],
      };
      if (overlayRef.current) init.domOverlay = { root: overlayRef.current };
      const session = await nav.xr.requestSession("immersive-ar", init);
      renderer.xr.setReferenceSpaceType("local");
      await renderer.xr.setSession(session);
      xrKind = "ar";
      placed = false;
      controls.enabled = false;
      dolly.position.set(0, 0, 0);
      dolly.rotation.set(0, 0, 0);
      camera.position.set(0, 0, 0);
      scene.background = null;
      scene.fog = null;
      if (world) {
        world.scale.setScalar(tabletopScale(radiusM));
        world.visible = false;
      }
      const viewer = await session.requestReferenceSpace("viewer");
      hitSource = (await session.requestHitTestSource?.({ space: viewer })) ?? null;
      session.addEventListener("end", onSessionEnd, { once: true });
      setInXr("ar");
    };

    const tmp = new THREE.Vector3();
    let last = performance.now();
    renderer.setAnimationLoop((time, frame) => {
      const dt = Math.min(0.1, (time - last) / 1000 || 0.016);
      last = time;
      if (xrKind === "ar" && frame && hitSource && !placed) {
        const ref = renderer.xr.getReferenceSpace();
        const hits = frame.getHitTestResults(hitSource);
        const pose = ref && hits.length ? hits[0].getPose(ref) : undefined;
        reticle.visible = !!pose;
        if (pose) reticle.matrix.fromArray(pose.transform.matrix);
      } else if (xrKind === "ar") {
        reticle.visible = false;
      }
      if (xrKind === "vr") {
        // Left stick moves, right stick turns (xr-standard mapping).
        const session = renderer.xr.getSession();
        session?.inputSources.forEach((src) => {
          const axes = src.gamepad?.axes;
          if (!axes || axes.length < 4) return;
          const ax = axes[2];
          const ay = axes[3];
          if (src.handedness === "right") {
            if (Math.abs(ax) > 0.3) dolly.rotation.y -= ax * dt * 1.6;
          } else if (Math.abs(ax) > 0.15 || Math.abs(ay) > 0.15) {
            const xrCam = renderer.xr.getCamera();
            xrCam.getWorldDirection(tmp);
            tmp.y = 0;
            tmp.normalize();
            const side = new THREE.Vector3(-tmp.z, 0, tmp.x);
            const speed = 4;
            dolly.position.addScaledVector(tmp, -ay * speed * dt);
            dolly.position.addScaledVector(side, ax * speed * dt);
          }
        });
        dolly.position.y = ground(dolly.position.x, dolly.position.z);
      } else if (!xrKind && modeRef.current === "walk") {
        const fast = keys.has("shift") ? 3 : 1;
        const speed = 6 * fast * dt;
        const fwd =
          (keys.has("w") || keys.has("arrowup") ? 1 : 0) -
          (keys.has("s") || keys.has("arrowdown") ? 1 : 0);
        const str = (keys.has("d") ? 1 : 0) - (keys.has("a") ? 1 : 0);
        const turn = (keys.has("arrowleft") ? 1 : 0) - (keys.has("arrowright") ? 1 : 0);
        yaw += turn * dt * 1.5;
        dolly.position.x += (-Math.sin(yaw) * fwd + Math.cos(yaw) * str) * speed;
        dolly.position.z += (-Math.cos(yaw) * fwd - Math.sin(yaw) * str) * speed;
        const lim = radiusM + 80;
        dolly.position.x = Math.max(-lim, Math.min(lim, dolly.position.x));
        dolly.position.z = Math.max(-lim, Math.min(lim, dolly.position.z));
        dolly.position.y = ground(dolly.position.x, dolly.position.z) + EYE_M;
        dolly.rotation.set(0, yaw, 0);
        camera.rotation.set(pitch, 0, 0);
      } else if (!xrKind) {
        controls.update();
      }
      renderer.render(scene, camera);
    });

    const ro = new ResizeObserver(() => {
      if (renderer.xr.isPresenting) return;
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    });
    ro.observe(host);

    const exportGlb = async () => {
      if (!world) throw new Error("Nothing to export yet.");
      const out = await new GLTFExporter().parseAsync(world, { binary: true });
      return new Blob([out as ArrayBuffer], { type: "model/gltf-binary" });
    };
    const exportUsdz = async () => {
      if (!world) throw new Error("Nothing to export yet.");
      // Quick Look shows models at real size, so export a tabletop copy.
      const wrap = new THREE.Group();
      const copy = world.clone();
      copy.position.set(0, -ground(0, 0), 0);
      wrap.add(copy);
      wrap.scale.setScalar(tabletopScale(radiusM));
      wrap.updateMatrixWorld(true);
      const out = await new USDZExporter().parseAsync(wrap);
      return new Blob([out as BlobPart], { type: "model/vnd.usdz+zip" });
    };
    const press = (key: string, down: boolean) => {
      if (down) keys.add(key);
      else keys.delete(key);
    };

    apiRef.current = { setMode: setViewMode, enterVR, enterAR, exportGlb, exportUsdz, press };

    return () => {
      disposed = true;
      apiRef.current = null;
      ro.disconnect();
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
      window.removeEventListener("pointermove", pm);
      window.removeEventListener("pointerup", pu);
      renderer.domElement.removeEventListener("pointerdown", pd);
      renderer.setAnimationLoop(null);
      void renderer.xr
        .getSession()
        ?.end()
        .catch(() => undefined);
      controls.dispose();
      if (world) disposeObject(world);
      reticle.geometry.dispose();
      (reticle.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [lat, lng, radiusM, data]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setMessage(null);
    try {
      await fn();
    } catch (err) {
      setMessage((err as Error)?.message ?? "That did not work on this device.");
    } finally {
      setBusy(null);
    }
  };

  const download = () =>
    run("Making the 3D file…", async () => {
      const blob = await apiRef.current!.exportGlb();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `halisia-neighbourhood-${lat.toFixed(4)}_${lng.toFixed(4)}-${radiusM}m.glb`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    });

  const makeQuickLook = () =>
    run("Making the iPhone AR file…", async () => {
      const blob = await apiRef.current!.exportUsdz();
      setUsdzUrl(URL.createObjectURL(blob));
    });

  const holdProps = (key: string) => ({
    onPointerDown: () => apiRef.current?.press(key, true),
    onPointerUp: () => apiRef.current?.press(key, false),
    onPointerLeave: () => apiRef.current?.press(key, false),
    onPointerCancel: () => apiRef.current?.press(key, false),
  });

  return (
    <div className="grid gap-3" data-testid="neighbourhood-open-viewer">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="inline-flex rounded-full border border-white/15 p-0.5"
          role="group"
          aria-label="How to move"
        >
          {(["orbit", "walk"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setMode(m);
                apiRef.current?.setMode(m);
              }}
              aria-pressed={mode === m}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ${
                mode === m ? "bg-accent text-accent-foreground" : "text-muted-foreground"
              }`}
            >
              {m === "orbit" ? "Fly around" : "Walk the streets"}
            </button>
          ))}
        </div>
        <KitButton
          size="sm"
          disabled={!xr.vr || !!busy}
          onClick={() => void run("Starting VR…", () => apiRef.current!.enterVR())}
        >
          {xr.vr ? "Walk in VR headset" : "VR: needs a WebXR headset"}
        </KitButton>
        {!isIOS && (
          <KitButton
            size="sm"
            disabled={!xr.ar || !!busy}
            onClick={() => void run("Starting AR…", () => apiRef.current!.enterAR())}
          >
            {xr.ar ? "Place on a table (AR)" : "AR: needs an ARCore phone in Chrome"}
          </KitButton>
        )}
        {isIOS && !usdzUrl && (
          <KitButton size="sm" disabled={!!busy} onClick={() => void makeQuickLook()}>
            Make iPhone AR file
          </KitButton>
        )}
        {usdzUrl && (
          <a rel="ar" href={usdzUrl} className="text-sm font-semibold text-primary underline">
            <img
              alt=""
              width={1}
              height={1}
              src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E"
            />
            View on a table (Quick Look)
          </a>
        )}
        <KitButton size="sm" variant="quiet" disabled={!!busy} onClick={() => void download()}>
          Download 3D file (GLB, opens in Blender)
        </KitButton>
      </div>

      <div className="relative h-[65vh] min-h-[380px] overflow-hidden rounded-2xl border border-white/10 bg-black/30">
        <div ref={hostRef} className="absolute inset-0" />
        {mode === "walk" && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <div className="pointer-events-auto grid grid-cols-3 gap-1.5 rounded-2xl bg-black/50 p-2 text-white">
              <span />
              <button
                type="button"
                className="rounded-lg bg-white/15 px-3 py-2 text-sm"
                aria-label="Walk forward"
                {...holdProps("w")}
              >
                ▲
              </button>
              <span />
              <button
                type="button"
                className="rounded-lg bg-white/15 px-3 py-2 text-sm"
                aria-label="Turn left"
                {...holdProps("arrowleft")}
              >
                ⟲
              </button>
              <button
                type="button"
                className="rounded-lg bg-white/15 px-3 py-2 text-sm"
                aria-label="Walk back"
                {...holdProps("s")}
              >
                ▼
              </button>
              <button
                type="button"
                className="rounded-lg bg-white/15 px-3 py-2 text-sm"
                aria-label="Turn right"
                {...holdProps("arrowright")}
              >
                ⟳
              </button>
            </div>
          </div>
        )}
        <div className="pointer-events-none absolute left-3 top-3 rounded-full bg-black/55 px-3 py-1 text-[11px] text-white">
          {terrainState === "loading"
            ? "Loading hills and valleys…"
            : terrainState === "ok"
              ? "Real terrain shown"
              : "Terrain unavailable: flat ground shown"}
        </div>
        {busy && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-sm text-white">
            {busy}
          </div>
        )}
      </div>

      {/* Shown over the camera during AR on phones that support it. */}
      <div
        ref={overlayRef}
        className={inXr === "ar" ? "fixed inset-x-0 bottom-6 flex justify-center" : "hidden"}
      >
        <div className="rounded-full bg-black/70 px-4 py-2 text-sm text-white">
          {arPlaced
            ? "Walk around the model. Close AR with your phone's back button."
            : "Point at a table or floor, then tap to place the neighbourhood."}
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        {mode === "walk"
          ? "Drag to look around. Use W A S D or the arrow keys (Shift to go faster), or hold the on-screen buttons."
          : "Drag to turn, pinch or scroll to zoom. In a VR headset, the left stick walks and the right stick turns."}
      </p>
      {message && <p className="text-sm text-amber-400">{message}</p>}
    </div>
  );
}
