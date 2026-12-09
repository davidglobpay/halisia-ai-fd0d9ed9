/**
 * Simulation exports: the film tour rendered frame by frame into an MP4 for
 * YouTube, Shorts, Reels, TikTok, Instagram, LinkedIn and X, and a 360°
 * equirectangular MP4 with spherical metadata for YouTube VR and headsets.
 *
 * Frames are rendered at exact times (frame i at i / fps seconds), so the
 * film is smooth at full resolution however slow the device renders. Where
 * the browser has no H.264 encoder (WebCodecs), the visible canvas is
 * recorded in real time to WebM instead, at the screen's own frame rate.
 */
import * as THREE from "three";
import { avcCodecs, muxMp4, type Mp4Sample } from "@/lib/mp4-mux";
import { tourLength, tourPose, type TourSite } from "./film-tour";
import type { Finisher } from "./render-quality";

export type FilmPreset = {
  key: string;
  label: string;
  platforms: string;
  width: number;
  height: number;
  /** Bits per second. */
  bitrate: number;
  vr?: boolean;
  /** Needs a computer: too heavy for phone GPUs. */
  desktopOnly?: boolean;
};

export const FILM_PRESETS: FilmPreset[] = [
  {
    key: "yt1080",
    label: "Landscape 1080p (16:9)",
    platforms: "YouTube, LinkedIn, X, Facebook",
    width: 1920,
    height: 1080,
    bitrate: 12_000_000,
  },
  {
    key: "yt4k",
    label: "Landscape 4K (16:9)",
    platforms: "YouTube 4K",
    width: 3840,
    height: 2160,
    bitrate: 45_000_000,
    desktopOnly: true,
  },
  {
    key: "vertical",
    label: "Vertical 1080×1920 (9:16)",
    platforms: "YouTube Shorts, Instagram Reels, TikTok, WhatsApp Status",
    width: 1080,
    height: 1920,
    bitrate: 10_000_000,
  },
  {
    key: "square",
    label: "Square 1080×1080 (1:1)",
    platforms: "Instagram and Facebook feed, LinkedIn",
    width: 1080,
    height: 1080,
    bitrate: 8_000_000,
  },
  {
    key: "vr360",
    label: "360° VR 4096×2048",
    platforms: "YouTube VR, Meta Quest, Facebook 360",
    width: 4096,
    height: 2048,
    bitrate: 40_000_000,
    vr: true,
    desktopOnly: true,
  },
];

export const FPS = 30;

/**
 * Bitrate share for "smaller files". At half the bitrate H.264 still keeps
 * architecture sharp at these sizes; YouTube and social apps re-encode
 * uploads anyway, so the saving costs little on screen.
 */
export const COMPACT_FACTOR = 0.5;

/**
 * Vertical field of view for a frame shape, keeping the tour's sense of
 * space: on a tall frame the camera opens up so the sides are not lost.
 */
export function fovFor(aspect: number, tourFov: number): number {
  if (aspect >= 16 / 9 - 0.01) return tourFov;
  // Keep the horizontal angle the tour has at 16:9, within limits.
  const h = 2 * Math.atan(Math.tan((tourFov * Math.PI) / 360) * (16 / 9));
  const v = (2 * Math.atan(Math.tan(h / 2) / aspect) * 180) / Math.PI;
  return Math.min(aspect < 1 ? 78 : 70, Math.max(tourFov, v));
}

/** Frames in a film of `seconds`. */
export function frameCount(seconds: number, fps = FPS): number {
  return Math.max(1, Math.round(seconds * fps));
}

/** Rough size of the file before it is made, for the button label. */
export function estimateMb(p: FilmPreset, seconds: number): number {
  return Math.round((p.bitrate * seconds) / 8 / 1_000_000);
}

export type FilmRig = {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  finisher: Finisher | null;
  hq: boolean;
  sun: THREE.DirectionalLight;
};

export type FilmProgress = { done: number; total: number; stage: "render" | "finish" };

export function canEncodeMp4(): boolean {
  return typeof window !== "undefined" && "VideoEncoder" in window && "VideoFrame" in window;
}

async function pickCodec(p: FilmPreset): Promise<string | null> {
  if (!canEncodeMp4()) return null;
  for (const codec of avcCodecs(p.width, p.height, FPS)) {
    try {
      const r = await VideoEncoder.isConfigSupported({
        codec,
        width: p.width,
        height: p.height,
        bitrate: p.bitrate,
        framerate: FPS,
        avc: { format: "avc" },
      });
      if (r.supported) return codec;
    } catch {
      /* try the next profile */
    }
  }
  return null;
}

/** Whether this browser can make a preset as MP4 (WebCodecs H.264 at that size). */
export async function supportsPreset(p: FilmPreset): Promise<boolean> {
  return (await pickCodec(p)) !== null;
}

/* ------------------------------------------------------------ 360 frames */

const EQUI_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const EQUI_FRAG = /* glsl */ `
uniform samplerCube tCube;
uniform float heading;
varying vec2 vUv;
void main() {
  float lon = (vUv.x - 0.5) * 6.28318530718 + heading;
  float lat = (vUv.y - 0.5) * 3.14159265359;
  vec3 d = vec3(cos(lat) * sin(lon), sin(lat), -cos(lat) * cos(lon));
  gl_FragColor = textureCube(tCube, vec3(-d.x, d.y, d.z));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** Heading (radians) that puts the camera's forward direction at the frame centre. */
export function headingOf(dirX: number, dirZ: number): number {
  return Math.atan2(dirX, -dirZ);
}

class Equirect {
  readonly target: THREE.WebGLCubeRenderTarget;
  readonly cube: THREE.CubeCamera;
  private readonly quad: THREE.Mesh;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mat: THREE.ShaderMaterial;

  constructor(faceSize: number) {
    this.target = new THREE.WebGLCubeRenderTarget(faceSize, {
      type: THREE.HalfFloatType,
      generateMipmaps: false,
    });
    this.cube = new THREE.CubeCamera(0.05, 2000, this.target);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { tCube: { value: this.target.texture }, heading: { value: 0 } },
      vertexShader: EQUI_VERT,
      fragmentShader: EQUI_FRAG,
      depthTest: false,
      depthWrite: false,
    });
    this.mat.toneMapped = true;
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3, heading: number) {
    this.cube.position.copy(at);
    this.cube.update(renderer, scene);
    this.mat.uniforms.heading.value = heading;
    renderer.setRenderTarget(null);
    renderer.render(this.quadScene, this.quadCam);
  }

  dispose() {
    this.target.dispose();
    this.mat.dispose();
    this.quad.geometry.dispose();
  }
}

/* --------------------------------------------------------------- render */

/**
 * Render the film tour to an MP4 blob. The caller pauses its own render loop
 * while this runs and restores the view afterwards (this restores sizes).
 */
export async function renderFilm(
  rig: FilmRig,
  site: TourSite,
  preset: FilmPreset,
  onProgress: (p: FilmProgress) => void,
  signal: AbortSignal,
): Promise<Blob> {
  const codec = await pickCodec(preset);
  if (!codec) throw new Error("This browser cannot encode MP4 video at that size.");
  const { renderer, camera, scene, sun } = rig;
  const seconds = tourLength(site);
  const total = frameCount(seconds);
  const W = preset.width;
  const H = preset.height;

  const prevRatio = renderer.getPixelRatio();
  const prevSize = renderer.getSize(new THREE.Vector2());
  const prevAspect = camera.aspect;
  const prevFov = camera.fov;
  const prevPos = camera.position.clone();
  const prevQuat = camera.quaternion.clone();
  const prevShadow = sun.shadow.mapSize.x;
  const fin = preset.vr ? null : rig.hq ? rig.finisher : null;

  const gl = renderer.getContext();
  const limit = Math.min(
    renderer.capabilities.maxTextureSize,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
  );
  if (W > limit || H > limit) throw new Error(`This device's graphics are limited to ${limit} px.`);

  const samples: Mp4Sample[] = [];
  // Held in an object: the encoder callbacks set these between awaits.
  const st: { avcC: Uint8Array | null; failure: Error | null } = { avcC: null, failure: null };
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const desc = meta?.decoderConfig?.description;
      if (desc && !st.avcC) {
        st.avcC =
          desc instanceof ArrayBuffer
            ? new Uint8Array(desc.slice(0))
            : new Uint8Array(
                (desc as ArrayBufferView).buffer.slice(
                  (desc as ArrayBufferView).byteOffset,
                  (desc as ArrayBufferView).byteOffset + (desc as ArrayBufferView).byteLength,
                ),
              );
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === "key" });
    },
    error: (e) => {
      st.failure = e instanceof Error ? e : new Error(String(e));
    },
  });
  encoder.configure({
    codec,
    width: W,
    height: H,
    bitrate: preset.bitrate,
    bitrateMode: "variable",
    framerate: FPS,
    latencyMode: "quality",
    avc: { format: "avc" },
  });

  const equi = preset.vr
    ? new Equirect(Math.min(2048, renderer.capabilities.maxCubemapSize))
    : null;
  renderer.setPixelRatio(1);
  renderer.setSize(W, H, false);
  camera.aspect = W / H;
  fin?.setSize(W, H, 1);
  if (prevShadow < 4096) {
    sun.shadow.mapSize.set(4096, 4096);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  const look = new THREE.Vector3();
  const dir = new THREE.Vector3();
  try {
    for (let i = 0; i < total; i++) {
      if (signal.aborted) throw new DOMException("Export cancelled.", "AbortError");
      if (st.failure) throw st.failure;
      const pose = tourPose(site, Math.min(seconds - 1e-3, i / FPS));
      if (!pose) break;
      camera.position.set(pose.pos.x, pose.pos.y, pose.pos.z);
      look.set(pose.look.x, pose.look.y, pose.look.z);
      camera.lookAt(look);
      camera.fov = fovFor(W / H, pose.fov);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      if (equi) {
        dir.subVectors(look, camera.position);
        equi.render(renderer, scene, camera.position, headingOf(dir.x, dir.z));
      } else if (fin) fin.render(camera);
      else renderer.render(scene, camera);

      const frame = new VideoFrame(renderer.domElement, {
        timestamp: Math.round((i * 1_000_000) / FPS),
        duration: Math.round(1_000_000 / FPS),
      });
      encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
      frame.close();
      // Let the encoder keep up, and the page stay responsive.
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 4));
      if (i % 3 === 0) {
        onProgress({ done: i + 1, total, stage: "render" });
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    onProgress({ done: total, total, stage: "finish" });
    await encoder.flush();
    if (st.failure) throw st.failure;
    if (!st.avcC) throw new Error("The encoder did not describe the video stream.");
    const bytes = muxMp4({
      width: W,
      height: H,
      fps: FPS,
      avcC: st.avcC,
      samples,
      spherical: !!preset.vr,
    });
    return new Blob([bytes as BlobPart], { type: "video/mp4" });
  } finally {
    if (encoder.state !== "closed") encoder.close();
    equi?.dispose();
    renderer.setPixelRatio(prevRatio);
    renderer.setSize(prevSize.x, prevSize.y, false);
    camera.aspect = prevAspect;
    camera.fov = prevFov;
    camera.position.copy(prevPos);
    camera.quaternion.copy(prevQuat);
    camera.updateProjectionMatrix();
    fin?.setSize(prevSize.x, prevSize.y, prevRatio);
    if (prevShadow < 4096) {
      sun.shadow.mapSize.set(prevShadow, prevShadow);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
  }
}

/**
 * Fallback for browsers without WebCodecs H.264: record the visible canvas
 * while the tour plays, as WebM (YouTube and most platforms accept it).
 */
export function recordCanvas(
  canvas: HTMLCanvasElement,
  seconds: number,
  signal: AbortSignal,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof MediaRecorder === "undefined" || !canvas.captureStream) {
      reject(new Error("This browser cannot record video."));
      return;
    }
    const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].find(
      (t) => MediaRecorder.isTypeSupported(t),
    );
    if (!type) {
      reject(new Error("This browser cannot record video."));
      return;
    }
    const stream = canvas.captureStream(FPS);
    const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 10_000_000 });
    const parts: Blob[] = [];
    rec.ondataavailable = (ev) => ev.data.size && parts.push(ev.data);
    rec.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (signal.aborted) reject(new DOMException("Export cancelled.", "AbortError"));
      else resolve(new Blob(parts, { type: type.split(";")[0] }));
    };
    rec.start(1000);
    const timer = setTimeout(() => rec.state !== "inactive" && rec.stop(), seconds * 1000 + 300);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      if (rec.state !== "inactive") rec.stop();
    });
  });
}
