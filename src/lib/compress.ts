/**
 * Smaller downloads without visible loss, using only what the browser has:
 *
 * - gzip (CompressionStream) for files with a lot of repetition, such as the
 *   3D model inside the interactive page; the page unpacks it itself.
 * - JPEG instead of PNG for opaque textures in 3D exports; PNG is kept for
 *   any texture that needs transparency.
 */
import * as THREE from "three";

export function canGzip(): boolean {
  return typeof CompressionStream !== "undefined" && typeof DecompressionStream !== "undefined";
}

export async function gzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function gunzipBytes(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const MAP_KEYS = [
  "map",
  "normalMap",
  "roughnessMap",
  "metalnessMap",
  "aoMap",
  "emissiveMap",
  "bumpMap",
  "displacementMap",
] as const;

/** Whether a material's colour map must keep its alpha channel. */
export function needsAlpha(m: THREE.Material): boolean {
  const s = m as THREE.MeshStandardMaterial;
  return m.transparent || m.alphaTest > 0 || !!s.alphaMap;
}

/**
 * Run an export with opaque textures marked as JPEG, then restore them.
 * Returns how many textures were switched.
 */
export async function withJpegTextures<T>(
  root: THREE.Object3D,
  fn: () => Promise<T>,
): Promise<{ result: T; switched: number }> {
  const changed: Array<{ tex: THREE.Texture; prev: unknown }> = [];
  const seen = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mats = (o as THREE.Mesh).material;
    if (!mats) return;
    for (const m of Array.isArray(mats) ? mats : [mats]) {
      for (const k of MAP_KEYS) {
        const tex = (m as unknown as Record<string, THREE.Texture | null | undefined>)[k];
        if (!tex || seen.has(tex)) continue;
        seen.add(tex);
        if (k === "map" && needsAlpha(m)) continue;
        if (tex.userData.mimeType) continue;
        changed.push({ tex, prev: tex.userData.mimeType });
        tex.userData.mimeType = "image/jpeg";
      }
    }
  });
  try {
    return { result: await fn(), switched: changed.length };
  } finally {
    for (const c of changed) {
      if (c.prev === undefined) delete c.tex.userData.mimeType;
      else c.tex.userData.mimeType = c.prev;
    }
  }
}
