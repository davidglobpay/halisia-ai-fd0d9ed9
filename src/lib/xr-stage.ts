/**
 * One immersive session for a three.js scene that was built for the screen:
 * VR at true scale with teleport, AR on a table as a model (clipped to a
 * square, like an architect's site model), or AR at full size.
 *
 * The host keeps its own scene and render loop. It hands over the objects to
 * show, calls `update()` once a frame from `renderer.setAnimationLoop`, and
 * gets them back untouched when the session ends.
 *
 * Works with Chrome on ARCore phones, Quest Browser (VR and passthrough),
 * Android XR and Vision Pro (VR; Apple offers no web AR). Hands and pinch
 * arrive as ordinary "select" events where the device supports them.
 */
import * as THREE from "three";

export type XrMode = "vr" | "ar-table" | "ar-full";

export type XrStageOptions = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** The host camera; its near plane is pulled in during the session so hands and table models are not cut. */
  camera?: THREE.PerspectiveCamera;
  /** Objects shown in the session; moved into a holder and put back afterwards. */
  content: THREE.Object3D[];
  /** Hidden during AR (sky, fog-like domes, huge ground planes). */
  hideInAr?: THREE.Object3D[];
  /** Also hidden for full-size AR, where only the building should stand in the room. */
  hideInFullAr?: THREE.Object3D[];
  /** VR teleport and AR model targets; defaults to all content. */
  teleportTargets?: THREE.Object3D[];
  /** World point under the visitor's feet when VR starts. */
  vrStart: THREE.Vector3;
  /** Direction the visitor faces when VR starts (radians about y; 0 looks along -z). */
  vrYaw?: number;
  /** The point placed on the table or floor in AR. */
  arCentre: THREE.Vector3;
  /** Half-width of the square shown on the table, in scene metres. */
  arRadiusM: number;
  /** Half-width of that square on the real table, metres. */
  tableHalfM?: number;
  /** HTML shown over the camera image on phones (exit and rotate buttons). */
  overlay?: HTMLElement | null;
  onChange?: (s: XrStatus) => void;
};

export type XrStatus = {
  mode: XrMode;
  /** Waiting for the person to point at a surface and tap. */
  placing: boolean;
  /** A surface has been found under the aim point. */
  surfaceFound: boolean;
  /** Scene metres per real metre (1 at full size). */
  scale: number;
  /** Plain-language line for the overlay. */
  hint: string;
  ended: boolean;
};

export type XrStage = {
  update: () => void;
  /** Turn the placed model about its centre. */
  rotate: (deg: number) => void;
  /** Pick a new spot (AR). */
  replace: () => void;
  end: () => void;
};

/** Scale for a table model: `radiusM` of scene fits in `tableHalfM` of table. */
export function tableScale(radiusM: number, tableHalfM = 0.35): number {
  const r = Math.max(1, radiusM);
  return tableHalfM / r;
}

/** Human scale read-out: 1:500 and so on, rounded to a tidy number. */
export function scaleLabel(scale: number): string {
  if (scale >= 0.999) return "full size";
  const n = 1 / scale;
  const tidy =
    n >= 1000 ? Math.round(n / 100) * 100 : n >= 100 ? Math.round(n / 10) * 10 : Math.round(n);
  return `1:${tidy}`;
}

/** The session features each mode asks for. Optional ones are skipped where missing. */
export function sessionInit(mode: XrMode, overlay?: HTMLElement | null): XRSessionInit {
  if (mode === "vr") return { optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"] };
  return {
    optionalFeatures: [
      "hit-test",
      "local-floor",
      "anchors",
      "hand-tracking",
      "light-estimation",
    ].concat(overlay ? ["dom-overlay"] : []),
    ...(overlay ? { domOverlay: { root: overlay } } : {}),
  };
}

type XrNav = Navigator & { xr?: XRSystem };

/** Which modes this browser offers. Never throws. */
export async function xrSupport(): Promise<{ vr: boolean; ar: boolean }> {
  const xr = typeof navigator !== "undefined" ? (navigator as XrNav).xr : undefined;
  if (!xr) return { vr: false, ar: false };
  const ask = (m: XRSessionMode) => xr.isSessionSupported(m).catch(() => false);
  const [vr, ar] = await Promise.all([ask("immersive-vr"), ask("immersive-ar")]);
  return { vr, ar };
}

/** Start a session. Must be called from a tap or click (browsers require it). */
export async function startXr(mode: XrMode, o: XrStageOptions): Promise<XrStage> {
  const xr = (navigator as XrNav).xr;
  if (!xr) throw new Error("This browser has no WebXR.");
  const { renderer, scene } = o;
  const isAr = mode !== "vr";
  const session = await xr.requestSession(
    isAr ? "immersive-ar" : "immersive-vr",
    sessionInit(mode, o.overlay),
  );

  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType(isAr ? "local" : "local-floor");
  let floorKnown = !isAr;
  try {
    await renderer.xr.setSession(session);
  } catch {
    // A headset without a floor reference: the origin is at eye height instead.
    floorKnown = false;
    renderer.xr.setReferenceSpaceType("local");
    await renderer.xr.setSession(session);
  }

  // Holder: outer = where it stands in the room; inner = which scene point sits there.
  const holder = new THREE.Group();
  holder.name = "xr-holder";
  const pivot = new THREE.Group();
  holder.add(pivot);
  scene.add(holder);
  const moved: { obj: THREE.Object3D; parent: THREE.Object3D | null }[] = [];
  for (const obj of o.content) {
    moved.push({ obj, parent: obj.parent });
    pivot.attach(obj);
  }

  const saved = {
    background: scene.background,
    fog: scene.fog,
    clearAlpha: renderer.getClearAlpha(),
    clipping: renderer.clippingPlanes,
    near: o.camera?.near ?? null,
    hidden: [] as { obj: THREE.Object3D; was: boolean }[],
  };
  const hide = (list?: THREE.Object3D[]) => {
    for (const obj of list ?? []) {
      saved.hidden.push({ obj, was: obj.visible });
      obj.visible = false;
    }
  };

  if (o.camera) {
    o.camera.near = 0.02;
    o.camera.updateProjectionMatrix();
  }
  const status: XrStatus = {
    mode,
    placing: isAr,
    surfaceFound: false,
    scale: 1,
    hint: "",
    ended: false,
  };
  const emit = () => o.onChange?.({ ...status });

  let hitSource: XRHitTestSource | null = null;
  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.07, 0.09, 40).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffb020 }),
  );
  reticle.matrixAutoUpdate = false;
  reticle.visible = false;
  scene.add(reticle);

  const ray = new THREE.Raycaster();
  const targets = o.teleportTargets ?? o.content;
  let yaw = 0;

  if (mode === "vr") {
    // Put the chosen standpoint at the visitor's feet, facing the chosen way.
    pivot.position.copy(o.vrStart).multiplyScalar(-1);
    yaw = -(o.vrYaw ?? 0);
    holder.rotation.y = yaw;
    if (!floorKnown) holder.position.y = -1.6;
    status.hint = "Point at the ground and pull the trigger (or pinch) to move there.";
  } else {
    scene.background = null;
    scene.fog = null;
    renderer.setClearAlpha(0);
    hide(o.hideInAr);
    if (mode === "ar-full") hide(o.hideInFullAr);
    pivot.position.copy(o.arCentre).multiplyScalar(-1);
    status.scale = mode === "ar-table" ? tableScale(o.arRadiusM, o.tableHalfM) : 1;
    holder.scale.setScalar(status.scale);
    holder.visible = false;
    try {
      const viewer = await session.requestReferenceSpace("viewer");
      hitSource = (await session.requestHitTestSource?.({ space: viewer })) ?? null;
    } catch {
      hitSource = null;
    }
    if (!hitSource) {
      // No surface finding on this device: float it in front of the visitor.
      holder.position.set(0, -0.4, -1.2);
      holder.visible = true;
      status.placing = false;
      status.hint = "This device cannot find surfaces, so the model floats in front of you.";
    } else {
      status.hint =
        mode === "ar-table"
          ? "Point at a table or the floor, then tap to set the model down."
          : "Point at open ground, then tap to stand the building there at full size.";
    }
  }
  emit();

  const half = o.tableHalfM ?? 0.35;
  const setClip = () => {
    if (mode !== "ar-table") return;
    const p = holder.position;
    renderer.clippingPlanes = [
      new THREE.Plane(new THREE.Vector3(1, 0, 0), -(p.x - half)),
      new THREE.Plane(new THREE.Vector3(-1, 0, 0), p.x + half),
      new THREE.Plane(new THREE.Vector3(0, 0, 1), -(p.z - half)),
      new THREE.Plane(new THREE.Vector3(0, 0, -1), p.z + half),
    ];
  };

  const onSelect = (ev: XRInputSourceEvent) => {
    if (isAr) {
      if (!status.placing || !reticle.visible) return;
      holder.position.setFromMatrixPosition(reticle.matrix);
      holder.visible = true;
      status.placing = false;
      reticle.visible = false;
      setClip();
      status.hint =
        mode === "ar-table"
          ? `Model at ${scaleLabel(status.scale)}. Walk around it; use Turn or Move to adjust.`
          : "Full size. Walk around and inside; use Turn or Move to adjust.";
      emit();
      return;
    }
    // VR teleport: follow the controller or hand ray to the ground.
    const ref = renderer.xr.getReferenceSpace();
    const pose = ref ? ev.frame.getPose(ev.inputSource.targetRaySpace, ref) : null;
    if (!pose) return;
    const m = new THREE.Matrix4().fromArray(pose.transform.matrix);
    const origin = new THREE.Vector3().setFromMatrixPosition(m);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(m);
    ray.set(origin, dir);
    const hit = ray.intersectObjects(targets, true).find((h) => h.face && h.face.normal.y > -0.2);
    if (!hit) return;
    // Shift the world so the hit point comes to the visitor's feet.
    holder.position.x -= hit.point.x;
    holder.position.z -= hit.point.z;
    holder.position.y -= hit.point.y;
  };
  session.addEventListener("select", onSelect);

  let ended = false;
  const cleanup = () => {
    if (ended) return;
    ended = true;
    session.removeEventListener("select", onSelect);
    hitSource?.cancel();
    // Undo the holder's moves first: `attach` keeps world positions, so the
    // objects then go back exactly where they were.
    holder.position.set(0, 0, 0);
    holder.rotation.set(0, 0, 0);
    holder.scale.setScalar(1);
    pivot.position.set(0, 0, 0);
    holder.updateMatrixWorld(true);
    for (const { obj, parent } of moved) {
      if (parent) parent.attach(obj);
      else scene.attach(obj);
    }
    scene.remove(holder);
    scene.remove(reticle);
    reticle.geometry.dispose();
    (reticle.material as THREE.Material).dispose();
    scene.background = saved.background;
    scene.fog = saved.fog;
    renderer.setClearAlpha(saved.clearAlpha);
    renderer.clippingPlanes = saved.clipping;
    for (const h of saved.hidden) h.obj.visible = h.was;
    if (o.camera && saved.near !== null) {
      o.camera.near = saved.near;
      o.camera.updateProjectionMatrix();
    }
    status.ended = true;
    status.hint = "";
    emit();
  };
  session.addEventListener("end", cleanup, { once: true });

  return {
    update() {
      if (!hitSource || !status.placing) return;
      const frame = renderer.xr.getFrame();
      const ref = renderer.xr.getReferenceSpace();
      if (!frame || !ref) return;
      const hit = frame.getHitTestResults(hitSource)[0];
      const pose = hit?.getPose(ref);
      reticle.visible = !!pose;
      if (pose) reticle.matrix.fromArray(pose.transform.matrix);
      if (status.surfaceFound !== !!pose) {
        status.surfaceFound = !!pose;
        emit();
      }
    },
    rotate(deg) {
      holder.rotation.y += (deg * Math.PI) / 180;
    },
    replace() {
      if (!isAr || !hitSource) return;
      holder.visible = false;
      renderer.clippingPlanes = saved.clipping;
      status.placing = true;
      status.hint = "Point at a surface, then tap to set the model down again.";
      emit();
    },
    end() {
      session.end().catch(() => cleanup());
    },
  };
}
