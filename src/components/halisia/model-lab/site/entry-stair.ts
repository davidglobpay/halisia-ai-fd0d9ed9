/**
 * Front steps for a house whose floor sits above the ground at its door,
 * and where a walker stands on them. The numbers are pure so they are unit
 * tested; `buildEntryStair` turns them into boxes.
 *
 * Kenyan practice (and the usual building-code range): risers 150–180 mm,
 * treads 250–300 mm. A planning picture, not a stair design.
 */
import * as THREE from "three";

/** The outer edge of the door step, house-local, and the way out (unit vector). */
export type Entry = { x: number; z: number; dx: number; dz: number };

export type StairPlan = {
  steps: number;
  riserM: number;
  treadM: number;
  /** Horizontal length of the flight, metres. */
  runM: number;
  widthM: number;
};

/** Top of the door step above the house origin (finished floor level). */
export const LANDING_TOP_M = 0.1;
const MAX_RISER_M = 0.175;
const TREAD_M = 0.28;
const WIDTH_M = 1.4;

/** Steps needed to climb `riseM` from the ground to the door step; null when a stair is not needed. */
export function planStair(riseM: number): StairPlan | null {
  if (!Number.isFinite(riseM) || riseM <= 0.2) return null;
  const steps = Math.ceil(riseM / MAX_RISER_M);
  return {
    steps,
    riserM: riseM / steps,
    treadM: TREAD_M,
    runM: steps * TREAD_M,
    widthM: WIDTH_M,
  };
}

/**
 * Where a walker's feet are on the stair or the door step (world height),
 * or null when (x, z) is not on them. `floorY` is the world height of the
 * house origin; coordinates are house-local x/z (the house is not rotated).
 */
export function feetOnEntry(
  entry: Entry,
  plan: StairPlan | null,
  floorY: number,
  x: number,
  z: number,
): number | null {
  const rx = x - entry.x;
  const rz = z - entry.z;
  const along = rx * entry.dx + rz * entry.dz; // outward from the step edge
  const across = Math.abs(rx * -entry.dz + rz * entry.dx);
  const half = (plan?.widthM ?? WIDTH_M) / 2;
  if (across > half) return null;
  if (along <= 0 && along > -0.7) return floorY + LANDING_TOP_M; // the door step itself
  if (!plan || along <= 0 || along > plan.runM) return null;
  const i = Math.min(plan.steps - 1, Math.floor(along / plan.treadM));
  return floorY + LANDING_TOP_M - (i + 1) * plan.riserM;
}

/** Where a walk begins: on the ground in front of the stair, facing the door. */
export function walkStart(entry: Entry, plan: StairPlan | null) {
  const out = (plan?.runM ?? 0) + 1.6;
  return {
    x: entry.x + entry.dx * out,
    z: entry.z + entry.dz * out,
    // The walk camera looks along (-sin yaw, -cos yaw); face back toward the door.
    yaw: Math.atan2(entry.dx, entry.dz),
  };
}

/** The flight as concrete boxes, in house-local space (y = 0 is floor level). */
export function buildEntryStair(
  entry: Entry,
  plan: StairPlan,
  groundLocalY: number,
  material: THREE.Material,
): THREE.Group {
  const g = new THREE.Group();
  g.name = "entry-stair";
  const base = groundLocalY - 0.3; // run every step into the ground
  for (let i = 0; i < plan.steps; i++) {
    const top = LANDING_TOP_M - (i + 1) * plan.riserM;
    const h = Math.max(0.05, top - base);
    const mid = (i + 0.5) * plan.treadM;
    const alongX = Math.abs(entry.dx) > 0.5;
    const geo = new THREE.BoxGeometry(
      alongX ? plan.treadM : plan.widthM,
      h,
      alongX ? plan.widthM : plan.treadM,
    );
    const m = new THREE.Mesh(geo, material);
    m.position.set(entry.x + entry.dx * mid, top - h / 2, entry.z + entry.dz * mid);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}
