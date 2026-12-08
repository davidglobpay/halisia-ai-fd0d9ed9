/**
 * Interior and exterior lighting in four layers, the way a lighting designer
 * plans a home:
 *
 *   ambient  soft overall fill so no room reads as a black box
 *   direct   the ceiling fittings (pendants, downlights, chandeliers)
 *   task     table lamps and under-cabinet light over the kitchen worktop
 *   feature  spotlights washing a living-room wall, and facade uplights
 *
 * Each layer has its own switch and dimmer, under a master dimmer, a colour
 * temperature and a colour theme. The numbers in the first half of this file
 * are pure, so they are unit tested without a GPU.
 */
import * as THREE from "three";
import type { SiteHouse } from "./site-house";

export type LayerKey = "ambient" | "direct" | "task" | "feature";
export const LAYERS: Array<{ key: LayerKey; label: string; hint: string }> = [
  { key: "ambient", label: "Ambient", hint: "Soft overall fill" },
  { key: "direct", label: "Direct", hint: "Ceiling pendants and downlights" },
  { key: "task", label: "Task", hint: "Table lamps and kitchen worktop" },
  { key: "feature", label: "Feature", hint: "Wall wash and facade uplights" },
];

export type ThemeKey = "warm" | "soft" | "neutral" | "daylight" | "cinematic" | "custom";

export type LightTheme = {
  key: ThemeKey;
  label: string;
  /** Colour temperature of ambient, direct and task light. */
  kelvin: number;
  /** Feature light colour as a hex string. */
  feature: string;
};

export const THEMES: LightTheme[] = [
  { key: "warm", label: "Warm home (2700 K)", kelvin: 2700, feature: "#ffc58a" },
  { key: "soft", label: "Soft white (3000 K)", kelvin: 3000, feature: "#ffd2a1" },
  { key: "neutral", label: "Neutral gallery (4000 K)", kelvin: 4000, feature: "#fff1e0" },
  { key: "daylight", label: "Daylight (5000 K)", kelvin: 5000, feature: "#f4f6ff" },
  {
    key: "cinematic",
    label: "Cinematic (warm key, teal accent)",
    kelvin: 2900,
    feature: "#4fd1c5",
  },
  { key: "custom", label: "Custom colour", kelvin: 3000, feature: "#c08bff" },
];

export type LightingState = {
  /** auto: on from dusk; on: always on; off: always off. */
  mode: "auto" | "on" | "off";
  /** Master dimmer, 0 to 2 (200%). */
  master: number;
  theme: ThemeKey;
  /** Overrides the theme's temperature when set. */
  kelvin: number;
  /** Feature colour (hex); follows the theme unless the theme is custom. */
  feature: string;
  layers: Record<LayerKey, { on: boolean; level: number }>;
};

export const DEFAULT_LIGHTING: LightingState = {
  mode: "auto",
  master: 1,
  theme: "warm",
  kelvin: 2700,
  feature: "#ffc58a",
  layers: {
    ambient: { on: true, level: 1 },
    direct: { on: true, level: 1 },
    task: { on: true, level: 1 },
    feature: { on: true, level: 1 },
  },
};

const clamp = (v: number, lo: number, hi: number) =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;

/** Pick a theme: sets the temperature and feature colour together. */
export function withTheme(s: LightingState, key: ThemeKey): LightingState {
  const t = THEMES.find((x) => x.key === key) ?? THEMES[0];
  return {
    ...s,
    theme: t.key,
    kelvin: t.kelvin,
    feature: key === "custom" ? s.feature : t.feature,
  };
}

/**
 * RGB (0..1) of a black body at `kelvin`, after Tanner Helland's fit of the
 * CIE data; accurate enough for picking a lamp colour between 1500 and 10000 K.
 */
export function kelvinToRgb(kelvin: number): { r: number; g: number; b: number } {
  const t = clamp(kelvin, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (v: number) => clamp(v, 0, 255) / 255;
  return { r: c(r), g: c(g), b: c(b) };
}

/** Whether the house lights are on, given the mode and whether it is dark outside. */
export function lightsOn(s: LightingState, night: boolean): boolean {
  return s.mode === "on" || (s.mode === "auto" && night);
}

/** Base brightness of one fitting in each layer at 100%, tuned to the viewer's exposure. */
export const BASE: Record<LayerKey, number> = {
  ambient: 0.45,
  direct: 3.2,
  task: 1.6,
  feature: 14,
};

/** Light intensity of one fitting in a layer, or 0 when switched off. */
export function layerIntensity(s: LightingState, layer: LayerKey, night: boolean): number {
  if (!lightsOn(s, night)) return 0;
  const l = s.layers[layer];
  if (!l?.on) return 0;
  return BASE[layer] * clamp(l.level, 0, 2) * clamp(s.master, 0, 2);
}

/** How many real lights a device can afford per layer (each one costs shader time). */
export function lightBudget(phone: boolean): Record<Exclude<LayerKey, "ambient">, number> {
  return phone ? { direct: 4, task: 2, feature: 2 } : { direct: 8, task: 6, feature: 6 };
}

/** Feature spot positions and aims (house-local): wash the living room's long wall, uplight the front. */
export type Spot = {
  pos: [number, number, number];
  aim: [number, number, number];
  angle: number;
  where: "inside" | "outside";
};

export function featureSpots(
  h: Pick<SiteHouse, "rooms" | "outlines" | "lengthM" | "widthM" | "heightM">,
  floorY: number,
  ceilingY: number,
): Spot[] {
  const spots: Spot[] = [];
  const living =
    h.rooms.find((r) => /living|lounge|sitting/i.test(r.name) && r.level === 0) ??
    [...h.rooms]
      .filter((r) => r.level === 0)
      .sort((a, b) => (b.x1 - b.x0) * (b.z1 - b.z0) - (a.x1 - a.x0) * (a.z1 - a.z0))[0];
  if (living) {
    const alongX = living.x1 - living.x0 >= living.z1 - living.z0;
    const top = floorY + ceilingY - 0.15;
    // Two downlights 0.4 m off the north (or west) wall, aimed at the wall below.
    for (const f of [0.3, 0.7]) {
      if (alongX) {
        const x = living.x0 + (living.x1 - living.x0) * f;
        spots.push({
          pos: [x, top, living.z0 + 0.4],
          aim: [x, floorY + 0.6, living.z0 + 0.02],
          angle: 0.55,
          where: "inside",
        });
      } else {
        const z = living.z0 + (living.z1 - living.z0) * f;
        spots.push({
          pos: [living.x0 + 0.4, top, z],
          aim: [living.x0 + 0.02, floorY + 0.6, z],
          angle: 0.55,
          where: "inside",
        });
      }
    }
  }
  // Facade uplights in the ground along the front (south) wall.
  const L = h.lengthM;
  const W = h.widthM;
  const wallTop = floorY + Math.min(h.heightM, 3.2);
  for (const f of [-0.35, 0.35]) {
    const x = L * f;
    spots.push({
      pos: [x, floorY - 0.05, W / 2 + 0.7],
      aim: [x, wallTop, W / 2],
      angle: 0.45,
      where: "outside",
    });
  }
  // Corner uplights.
  for (const sx of [-1, 1]) {
    spots.push({
      pos: [sx * (L / 2 + 0.6), floorY - 0.05, W / 2 + 0.6],
      aim: [sx * (L / 2), wallTop, W / 2],
      angle: 0.5,
      where: "outside",
    });
  }
  return spots;
}

// --------------------------------------------------------------- three.js

const hex = (c: string) => new THREE.Color(/^#[0-9a-f]{6}$/i.test(c) ? c : "#ffffff");

/** The real lights for one house. Build once per house; dispose before rebuilding. */
export class LightingRig {
  private readonly ambient: THREE.HemisphereLight;
  private readonly task: THREE.PointLight[];
  private readonly feature: THREE.SpotLight[];
  private readonly targets: THREE.Object3D[] = [];
  private readonly holder = new THREE.Group();

  constructor(
    private readonly house: SiteHouse,
    phone: boolean,
  ) {
    const budget = lightBudget(phone);
    this.holder.name = "lighting-rig";
    // House-local, like every point the house registered.
    house.group.add(this.holder);
    this.ambient = new THREE.HemisphereLight(0xfff2e0, 0x40342a, 0);
    this.ambient.name = "ambient-fill";
    this.ambient.visible = false;
    this.holder.add(this.ambient);

    // Direct: the house's own ceiling lights, capped further on phones.
    house.lights.forEach((l, i) => {
      if (i >= budget.direct) {
        l.visible = false;
        l.userData.overBudget = true;
      }
    });

    this.task = house.taskPoints.slice(0, budget.task).map((p) => {
      const l = new THREE.PointLight(0xffe2b8, 0, 3.2, 2);
      l.position.copy(p);
      l.visible = false;
      l.name = "task-light";
      this.holder.add(l);
      return l;
    });

    // House-local metres: y = 0 is the underside of the floor.
    const ceiling = house.drawing ? house.drawing.wallHeightM - 0.1 : 2.4;
    const spots = featureSpots(house, 0, ceiling).slice(0, budget.feature);
    this.feature = spots.map((s) => {
      const l = new THREE.SpotLight(0xffc58a, 0, 9, s.angle, 0.65, 2);
      l.position.set(...s.pos);
      const tgt = new THREE.Object3D();
      tgt.position.set(...s.aim);
      this.holder.add(tgt);
      this.targets.push(tgt);
      l.target = tgt;
      l.visible = false;
      l.name = `feature-${s.where}`;
      this.holder.add(l);
      return l;
    });
  }

  /** Counts for the panel: how many real fittings each layer drives. */
  counts(): Record<LayerKey, number> {
    return {
      ambient: 1,
      direct: this.house.lights.filter((l) => !l.userData.overBudget).length,
      task: this.task.length,
      feature: this.feature.length,
    };
  }

  apply(s: LightingState, night: boolean): void {
    const warm = kelvinToRgb(s.kelvin);
    const tint = new THREE.Color(warm.r, warm.g, warm.b);
    const set = (l: THREE.Light, layer: LayerKey) => {
      const i = layerIntensity(s, layer, night);
      l.intensity = i;
      l.visible = i > 0 && !l.userData.overBudget;
    };
    set(this.ambient, "ambient");
    this.ambient.color.copy(tint);
    for (const l of this.house.lights) {
      set(l, "direct");
      l.color.copy(tint);
    }
    for (const l of this.task) {
      set(l, "task");
      l.color.copy(tint);
    }
    const fc = hex(s.feature);
    for (const l of this.feature) {
      set(l, "feature");
      l.color.copy(fc);
    }
    // Lamp shades glow with the direct and task layers.
    const glow = Math.max(
      layerIntensity(s, "direct", night) / BASE.direct,
      layerIntensity(s, "task", night) / BASE.task,
    );
    const mat = this.house.lampMaterial;
    mat.emissiveIntensity = glow > 0 ? 1.6 * glow : 0.15;
    mat.emissive.copy(tint);
  }

  dispose(): void {
    for (const l of [this.ambient, ...this.task, ...this.feature]) l.dispose();
    this.holder.removeFromParent();
  }
}
