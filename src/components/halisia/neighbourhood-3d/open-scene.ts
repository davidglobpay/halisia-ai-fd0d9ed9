/**
 * Builds the open-data neighbourhood: terrain, extruded OpenStreetMap
 * buildings grouped by height band, roads and a centre marker. Everything
 * here comes from open data, so the same group can be shown on screen, in VR,
 * in AR, and exported as GLB (Blender, Scene Viewer) or USDZ (Quick Look).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  toLocalMetres,
  type InfraKind,
  type InfraLine,
  type NearbyBuilding,
} from "@/lib/site-context";
import {
  HEIGHT_BANDS,
  NEIGHBOURHOOD_DISCLAIMER,
  OPEN_DATA_CREDIT,
  UNKNOWN_HEIGHT_COLOR,
  isRecordedHeight,
} from "@/lib/neighbourhood-3d";

export type GroundFn = (x: number, z: number) => number;

const ROAD_STYLE: Partial<Record<InfraKind, { color: number; lift: number }>> = {
  major: { color: 0x6e6e72, lift: 0.3 },
  road: { color: 0x7c7c80, lift: 0.28 },
  minor: { color: 0x8e8e92, lift: 0.26 },
  track: { color: 0xa88f69, lift: 0.24 },
  path: { color: 0xc9bc9f, lift: 0.22 },
  rail: { color: 0x6b5545, lift: 0.32 },
};

export function buildGround(radiusM: number, ground: GroundFn): THREE.Mesh {
  const span = radiusM * 2 + 240;
  const seg = 128;
  const geo = new THREE.PlaneGeometry(span, span, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, ground(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x8fa36b, roughness: 0.97, metalness: 0 }),
  );
  mesh.name = "ground";
  mesh.receiveShadow = true;
  return mesh;
}

export function buildBuildings(
  buildings: readonly NearbyBuilding[],
  origin: { lat: number; lng: number },
  radiusM: number,
  ground: GroundFn,
): THREE.Group {
  const perBand: THREE.BufferGeometry[][] = HEIGHT_BANDS.map(() => []);
  const unknown: THREE.BufferGeometry[] = [];
  for (const b of buildings) {
    const ring = b.ring.map((q) => toLocalMetres(q.lat, q.lng, origin.lat, origin.lng));
    if (ring.length < 3) continue;
    const cx = ring.reduce((a, p) => a + p.x, 0) / ring.length;
    const cz = ring.reduce((a, p) => a + p.z, 0) / ring.length;
    if (Math.hypot(cx, cz) > radiusM + 20) continue;
    const shape = new THREE.Shape(ring.map((p) => new THREE.Vector2(p.x, -p.z)));
    const base = Math.min(...ring.map((p) => ground(p.x, p.z))) - 0.4;
    const geo = new THREE.ExtrudeGeometry(shape, { depth: b.heightM + 0.4, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, base, 0);
    if (!isRecordedHeight(b)) {
      unknown.push(geo);
      continue;
    }
    let band = HEIGHT_BANDS.findIndex((h) => b.heightM <= h.upTo);
    if (band < 0) band = HEIGHT_BANDS.length - 1;
    perBand[band].push(geo);
  }
  const group = new THREE.Group();
  group.name = "osm-buildings";
  const add = (list: THREE.BufferGeometry[], color: number, name: string) => {
    if (!list.length) return;
    const merged = mergeGeometries(list, false);
    list.forEach((g) => g.dispose());
    if (!merged) return;
    const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }));
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  perBand.forEach((list, i) =>
    add(list, HEIGHT_BANDS[i].color, `buildings-${HEIGHT_BANDS[i].label}`),
  );
  add(unknown, UNKNOWN_HEIGHT_COLOR, "buildings-height-not-mapped");
  return group;
}

export function buildRoads(
  lines: readonly InfraLine[],
  origin: { lat: number; lng: number },
  radiusM: number,
  ground: GroundFn,
): THREE.Group {
  const byKind = new Map<InfraKind, number[]>();
  const limit = radiusM + 60;
  for (const line of lines) {
    const style = ROAD_STYLE[line.kind];
    if (!style) continue;
    const pts = line.points.map((q) => toLocalMetres(q.lat, q.lng, origin.lat, origin.lng));
    const arr = byKind.get(line.kind) ?? [];
    const half = Math.max(0.6, line.widthM / 2);
    // Short pieces, so the ribbon follows the hills instead of floating over dips.
    const fine: Array<{ x: number; z: number }> = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const steps = Math.min(200, Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 8)));
      for (let k = 0; k < steps; k++)
        fine.push({ x: a.x + ((b.x - a.x) * k) / steps, z: a.z + ((b.z - a.z) * k) / steps });
    }
    fine.push(pts[pts.length - 1]);
    for (let i = 0; i < fine.length - 1; i++) {
      const a = fine[i];
      const b = fine[i + 1];
      if (Math.hypot(a.x, a.z) > limit || Math.hypot(b.x, b.z) > limit) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.01) continue;
      const nx = (-dz / len) * half;
      const nz = (dx / len) * half;
      const y = (x: number, z: number) => ground(x, z) + style.lift;
      const p1 = [a.x + nx, y(a.x + nx, a.z + nz), a.z + nz];
      const p2 = [a.x - nx, y(a.x - nx, a.z - nz), a.z - nz];
      const p3 = [b.x + nx, y(b.x + nx, b.z + nz), b.z + nz];
      const p4 = [b.x - nx, y(b.x - nx, b.z - nz), b.z - nz];
      arr.push(...p1, ...p3, ...p2, ...p2, ...p3, ...p4);
    }
    byKind.set(line.kind, arr);
  }
  const group = new THREE.Group();
  group.name = "osm-roads";
  for (const [kind, arr] of byKind) {
    if (!arr.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3));
    geo.setAttribute(
      "uv",
      new THREE.Float32BufferAttribute(new Array((arr.length / 3) * 2).fill(0), 2),
    );
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: ROAD_STYLE[kind]?.color ?? 0x555555,
        roughness: 0.95,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );
    mesh.name = `roads-${kind}`;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

/** A tall thin beam and a ring on the ground at the chosen point. Not a boundary. */
export function buildCentreMarker(ground: GroundFn): THREE.Group {
  const group = new THREE.Group();
  group.name = "centre-marker";
  const y = ground(0, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x19c2a0,
    emissive: 0x0d7a66,
    emissiveIntensity: 0.6,
    roughness: 0.4,
  });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 40, 12), mat);
  beam.position.set(0, y + 20, 0);
  group.add(beam);
  const ring = new THREE.Mesh(new THREE.RingGeometry(9, 11, 48), mat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, y + 0.3, 0);
  group.add(ring);
  return group;
}

/** The whole exportable neighbourhood, with credits carried in the file's extras. */
export function buildNeighbourhoodWorld(input: {
  origin: { lat: number; lng: number };
  radiusM: number;
  buildings: readonly NearbyBuilding[];
  lines: readonly InfraLine[];
  ground: GroundFn;
}): THREE.Group {
  const world = new THREE.Group();
  world.name = "halisia-neighbourhood";
  world.userData = {
    credit: OPEN_DATA_CREDIT,
    disclaimer: NEIGHBOURHOOD_DISCLAIMER,
    centre: { lat: input.origin.lat, lng: input.origin.lng },
    radiusM: input.radiusM,
    units: "metres; x east, y up, z south",
  };
  world.add(buildGround(input.radiusM, input.ground));
  world.add(buildRoads(input.lines, input.origin, input.radiusM, input.ground));
  world.add(buildBuildings(input.buildings, input.origin, input.radiusM, input.ground));
  world.add(buildCentreMarker(input.ground));
  return world;
}

export function disposeObject(root: THREE.Object3D) {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}
