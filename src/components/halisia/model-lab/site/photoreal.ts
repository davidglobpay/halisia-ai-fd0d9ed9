/**
 * Photoreal stills by path tracing: light bounces between surfaces, so rooms
 * fill with soft indirect light, shadows soften with distance, glass and
 * polished floors reflect, and lamps glow into their surroundings. Runs on
 * the viewer's own WebGL renderer with the open-source three-gpu-pathtracer
 * (MIT, bundled in src/vendor), so it is free and works offline once loaded.
 *
 * Quality grows with samples; a computer's graphics card is needed for
 * reasonable times. Fog and hemisphere fill lights do not take part in path
 * tracing (everything else does).
 */
import * as THREE from "three";

export type PhotorealQuality = {
  key: "draft" | "high" | "ultra";
  label: string;
  samples: number;
  bounces: number;
};

export const PHOTOREAL_QUALITIES: PhotorealQuality[] = [
  { key: "draft", label: "Preview (fast)", samples: 48, bounces: 3 },
  { key: "high", label: "High", samples: 256, bounces: 5 },
  { key: "ultra", label: "Ultra (slow)", samples: 1024, bounces: 7 },
];

export type PhotorealSize = { key: string; label: string; width: number; height: number };
export const PHOTOREAL_SIZES: PhotorealSize[] = [
  { key: "1080p", label: "1920 × 1080", width: 1920, height: 1080 },
  { key: "4k", label: "3840 × 2160 (4K)", width: 3840, height: 2160 },
  { key: "square", label: "2048 × 2048 (square)", width: 2048, height: 2048 },
  { key: "vertical", label: "1440 × 2560 (vertical)", width: 1440, height: 2560 },
];

export type PhotorealRig = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
};

/**
 * Objects the path tracer cannot read: custom-shader meshes (the procedural
 * sky dome), points, lines and sprites. They are hidden while it renders; the
 * photographed sky environment lights and backs the picture instead.
 */
export function unsupportedForTracing(o: THREE.Object3D): boolean {
  const any = o as THREE.Object3D & {
    isMesh?: boolean;
    isPoints?: boolean;
    isLine?: boolean;
    isSprite?: boolean;
    material?: THREE.Material | THREE.Material[];
  };
  if (any.isPoints || any.isLine || any.isSprite) return true;
  if (!any.isMesh || !any.material) return false;
  const mats = Array.isArray(any.material) ? any.material : [any.material];
  return mats.some((m) => !((m as THREE.MeshStandardMaterial).color instanceof THREE.Color));
}

/**
 * Sky for path tracing from the haze colour the viewer sets for the time of
 * day: a deeper blue overhead, the haze at the horizon, darker below.
 */
export function skyColours(haze: THREE.Color | null): { top: THREE.Color; bottom: THREE.Color } {
  const h = haze ? haze.clone() : new THREE.Color(0xc9d7e3);
  return {
    top: h.clone().lerp(new THREE.Color(0x3d78c2), 0.55),
    bottom: h.clone().multiplyScalar(0.45),
  };
}

export type PhotorealProgress = { samples: number; target: number; stage: "prepare" | "render" };

/**
 * Lens for a cinematic look: focus on what the camera looks at, with a
 * shallow depth of field (f/2.8) or deep focus (f/16).
 */
export function lensFor(
  focusM: number,
  cinematic: boolean,
): { fStop: number; focusDistance: number } {
  return { fStop: cinematic ? 2.8 : 16, focusDistance: Math.max(0.5, focusM) };
}

/** Rough minutes for a render, from a measured samples-per-second rate. */
export function minutesLeft(done: number, target: number, perSecond: number): number | null {
  if (!(perSecond > 0) || done >= target) return null;
  return Math.max(1, Math.round((target - done) / perSecond / 60));
}

export async function renderPhotoreal(
  rig: PhotorealRig,
  opts: {
    width: number;
    height: number;
    quality: PhotorealQuality;
    cinematic: boolean;
    focusM: number;
    format: "jpeg" | "webp";
    onProgress: (p: PhotorealProgress) => void;
    signal: AbortSignal;
  },
): Promise<Blob> {
  const { WebGLPathTracer, PhysicalCamera, GradientEquirectTexture } =
    await import("@/vendor/three-gpu-pathtracer/index.js");
  const { renderer, scene, camera } = rig;
  const W = opts.width;
  const H = opts.height;
  const gl = renderer.getContext();
  const limit = Math.min(
    renderer.capabilities.maxTextureSize,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
  );
  if (W > limit || H > limit) throw new Error(`This device's graphics are limited to ${limit} px.`);

  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevFog = scene.fog;
  const prevEnv = scene.environment;
  const prevBg = scene.background;

  const cam = new PhysicalCamera(camera.fov, W / H, camera.near, camera.far);
  cam.position.copy(camera.position);
  cam.quaternion.copy(camera.quaternion);
  const lens = lensFor(opts.focusM, opts.cinematic);
  cam.fStop = lens.fStop;
  cam.focusDistance = lens.focusDistance;
  cam.apertureBlades = opts.cinematic ? 7 : 0;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld(true);

  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  // Fog is a raster effect; the path tracer works in clear air.
  scene.fog = null;
  const hidden: THREE.Object3D[] = [];
  scene.traverse((o) => {
    if (o.visible && unsupportedForTracing(o)) hidden.push(o);
  });
  for (const o of hidden) o.visible = false;
  // The path tracer needs an equirectangular sky; the viewer keeps a pre-filtered
  // cube one. Use a gradient sky tinted like the current haze (the sun is a real light).
  const sky = skyColours(
    prevFog instanceof THREE.Fog || prevFog instanceof THREE.FogExp2 ? prevFog.color : null,
  );
  const grad = new GradientEquirectTexture(256);
  grad.topColor.copy(sky.top);
  grad.bottomColor.copy(sky.bottom);
  grad.exponent = 1.6;
  grad.update();
  scene.environment = grad;
  scene.background = grad;

  const pt = new WebGLPathTracer(renderer);
  try {
    opts.onProgress({ samples: 0, target: opts.quality.samples, stage: "prepare" });
    await new Promise((r) => setTimeout(r, 30));
    pt.renderDelay = 0;
    pt.fadeDuration = 0;
    pt.minSamples = 1;
    pt.dynamicLowRes = false;
    pt.rasterizeScene = false;
    pt.renderToCanvas = true;
    pt.renderScale = 1;
    pt.bounces = opts.quality.bounces;
    pt.transmissiveBounces = 6;
    pt.filterGlossyFactor = 0.5;
    pt.multipleImportanceSampling = true;
    pt.tiles.set(W * H > 4_000_000 ? 3 : 2, W * H > 4_000_000 ? 3 : 2);
    pt.textureSize.set(2048, 2048);
    pt.setScene(scene, cam);

    let last = 0;
    while (pt.samples < opts.quality.samples) {
      if (opts.signal.aborted) throw new DOMException("Render cancelled.", "AbortError");
      pt.renderSample();
      const now = performance.now();
      if (now - last > 120) {
        last = now;
        opts.onProgress({
          samples: Math.floor(pt.samples),
          target: opts.quality.samples,
          stage: (pt as unknown as { isCompiling?: boolean }).isCompiling ? "prepare" : "render",
        });
        // Let the page breathe between batches.
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    const type = opts.format === "webp" ? "image/webp" : "image/jpeg";
    const blob = await new Promise<Blob | null>((res) =>
      renderer.domElement.toBlob(res, type, opts.format === "webp" ? 0.92 : 0.93),
    );
    if (!blob) throw new Error("The picture could not be read back.");
    return blob;
  } finally {
    pt.dispose();
    for (const o of hidden) o.visible = true;
    scene.environment = prevEnv;
    scene.background = prevBg;
    grad.dispose();
    scene.fog = prevFog;
    renderer.setPixelRatio(prevRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
  }
}
