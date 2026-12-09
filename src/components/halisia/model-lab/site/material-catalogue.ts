/**
 * Surface finishes for the material studio. Photographed finishes are
 * Poly Haven textures (CC0, no attribution required, credited anyway),
 * loaded at 1k straight from Poly Haven's CDN; two common Kenyan finishes
 * with no good free photo set are drawn here.
 */
import * as THREE from "three";

export type Finish = {
  key: string;
  label: string;
  group: "Walls" | "Floors" | "Roofs";
  /** Poly Haven asset id, when photographed. */
  polyhaven?: string;
  /** File stem of the colour map when it is not "<id>_diff". */
  diffuseStem?: string;
  /** Metres covered by one texture tile. */
  tileM: number;
  roughness: number;
  metalness: number;
  normalStrength: number;
  /** Base colour when there is no colour map. */
  tint: number;
  note: string;
  procedural?: { map: () => THREE.Texture; normal?: () => THREE.Texture };
};

const PH = "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k";

export function finishUrls(f: Finish): { map?: string; normal?: string; rough?: string } {
  if (!f.polyhaven) return {};
  const id = f.polyhaven;
  return {
    map: `${PH}/${id}/${f.diffuseStem ?? `${id}_diff`}_1k.jpg`,
    normal: `${PH}/${id}/${id}_nor_gl_1k.jpg`,
    rough: `${PH}/${id}/${id}_rough_1k.jpg`,
  };
}

function canvas(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d");
  if (g) draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Corrugated iron sheet (mabati): painted colour, ridges as a normal map. */
function mabatiMap(hex: string) {
  return () => {
    const t = canvas(256, (g, s) => {
      g.fillStyle = hex;
      g.fillRect(0, 0, s, s);
      for (let x = 0; x < s; x++) {
        const shade = 0.5 + 0.5 * Math.sin((x / s) * Math.PI * 2 * 8);
        g.fillStyle = `rgba(0,0,0,${0.12 * shade})`;
        g.fillRect(x, 0, 1, s);
      }
    });
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
}
function mabatiNormal() {
  return canvas(256, (g, s) => {
    for (let x = 0; x < s; x++) {
      // Slope of a sine profile, 8 ridges per tile, encoded in the red channel.
      const slope = Math.cos((x / s) * Math.PI * 2 * 8);
      const r = Math.round(128 + 110 * slope);
      g.fillStyle = `rgb(${r},128,${Math.round(255 - Math.abs(slope) * 40)})`;
      g.fillRect(x, 0, 1, s);
    }
  });
}

/** Ceramic floor tiles: 4 × 4 tiles per texture with grout lines. */
function tilesMap() {
  const t = canvas(512, (g, s) => {
    g.fillStyle = "#9c968c";
    g.fillRect(0, 0, s, s);
    const n = 4;
    const cell = s / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const v = 222 + Math.round(((i * 7 + j * 13) % 9) - 4);
        g.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
        g.fillRect(i * cell + 3, j * cell + 3, cell - 6, cell - 6);
      }
  });
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function tilesNormal() {
  return canvas(512, (g, s) => {
    g.fillStyle = "rgb(128,128,255)";
    g.fillRect(0, 0, s, s);
    const cell = s / 4;
    for (let i = 0; i <= 4; i++) {
      const p = i * cell;
      g.fillStyle = "rgb(70,128,230)";
      g.fillRect(p - 3, 0, 3, s);
      g.fillStyle = "rgb(186,128,230)";
      g.fillRect(p, 0, 3, s);
      g.fillStyle = "rgb(128,186,230)";
      g.fillRect(0, p - 3, s, 3);
      g.fillStyle = "rgb(128,70,230)";
      g.fillRect(0, p, s, 3);
    }
  });
}

export const FINISHES: Finish[] = [
  {
    key: "plaster",
    label: "Painted plaster (smooth render)",
    group: "Walls",
    polyhaven: "painted_plaster_wall",
    tileM: 2,
    roughness: 0.85,
    metalness: 0,
    normalStrength: 1,
    tint: 0xe8e2d6,
    note: "Matt paint scatters light evenly; a low light shows the trowel texture.",
  },
  {
    key: "stone",
    label: "Natural dressed stone",
    group: "Walls",
    polyhaven: "stone_wall",
    tileM: 2,
    roughness: 0.9,
    metalness: 0,
    normalStrength: 1.4,
    tint: 0xb9ad98,
    note: "Rough stone reads deeply under low sun and flattens at midday.",
  },
  {
    key: "brick",
    label: "Face brick",
    group: "Walls",
    polyhaven: "brick_wall_001",
    diffuseStem: "brick_wall_001_diffuse",
    tileM: 2,
    roughness: 0.88,
    metalness: 0,
    normalStrength: 1.2,
    tint: 0x9b5a43,
    note: "Brick mortar joints catch shadow; colour warms under evening light.",
  },
  {
    key: "laminate",
    label: "Wood laminate floor",
    group: "Floors",
    polyhaven: "laminate_floor_02",
    tileM: 2,
    roughness: 0.6,
    metalness: 0,
    normalStrength: 0.6,
    tint: 0xa4774f,
    note: "A satin finish: you see a soft sheen towards the light.",
  },
  {
    key: "marble",
    label: "Polished marble tiles (beige)",
    group: "Floors",
    polyhaven: "marble_01",
    tileM: 1.2,
    roughness: 0.2,
    metalness: 0,
    normalStrength: 0.3,
    tint: 0xe7e4df,
    note: "Polished stone reflects lamps and windows; glare shows from low angles.",
  },
  {
    key: "concrete",
    label: "Polished concrete / screed",
    group: "Floors",
    polyhaven: "concrete_floor_02",
    tileM: 2,
    roughness: 0.7,
    metalness: 0,
    normalStrength: 0.8,
    tint: 0x9a9893,
    note: "Concrete varies in tone; sealed finishes add a faint sheen.",
  },
  {
    key: "ceramic",
    label: "Ceramic floor tiles (60 × 60 cm)",
    group: "Floors",
    tileM: 2.4,
    roughness: 0.35,
    metalness: 0,
    normalStrength: 1,
    tint: 0xffffff,
    note: "Glazed tiles reflect light; grout lines show the setting-out.",
    procedural: { map: tilesMap, normal: tilesNormal },
  },
  {
    key: "clay_tiles",
    label: "Clay roof tiles",
    group: "Roofs",
    polyhaven: "clay_roof_tiles",
    tileM: 2,
    roughness: 0.8,
    metalness: 0,
    normalStrength: 1.3,
    tint: 0xa0472f,
    note: "Tile profiles cast strong shadows at low sun.",
  },
  {
    key: "mabati_maroon",
    label: "Painted iron sheets (mabati), maroon",
    group: "Roofs",
    tileM: 0.6,
    roughness: 0.45,
    metalness: 0.6,
    normalStrength: 1.6,
    tint: 0xffffff,
    note: "Pre-painted steel: a gloss band runs along the ridges towards the sun.",
    procedural: { map: mabatiMap("#6e1f1b"), normal: mabatiNormal },
  },
  {
    key: "mabati_green",
    label: "Painted iron sheets (mabati), green",
    group: "Roofs",
    tileM: 0.6,
    roughness: 0.45,
    metalness: 0.6,
    normalStrength: 1.6,
    tint: 0xffffff,
    note: "Pre-painted steel: a gloss band runs along the ridges towards the sun.",
    procedural: { map: mabatiMap("#2f5a3a"), normal: mabatiNormal },
  },
];

export type LightPreset = {
  key: string;
  label: string;
  kind: "sun" | "lamp" | "spot";
  kelvin: number;
  intensity: number;
  ambient: number;
  exposure: number;
};

export const LIGHTS: LightPreset[] = [
  {
    key: "midday",
    label: "Daylight sun",
    kind: "sun",
    kelvin: 5600,
    intensity: 3.2,
    ambient: 0.9,
    exposure: 1,
  },
  {
    key: "golden",
    label: "Golden hour sun",
    kind: "sun",
    kelvin: 3200,
    intensity: 2.6,
    ambient: 0.45,
    exposure: 1.05,
  },
  {
    key: "overcast",
    label: "Overcast sky",
    kind: "sun",
    kelvin: 6500,
    intensity: 0.5,
    ambient: 1.6,
    exposure: 1,
  },
  {
    key: "lamp",
    label: "Evening lamp (warm)",
    kind: "lamp",
    kelvin: 2700,
    intensity: 6,
    ambient: 0.12,
    exposure: 1.2,
  },
  {
    key: "spot",
    label: "Feature spotlight",
    kind: "spot",
    kelvin: 3000,
    intensity: 40,
    ambient: 0.12,
    exposure: 1.1,
  },
];
