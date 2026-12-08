import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  decodeTerrarium,
  groundAtFactory,
  levelToPlot,
  loadContextTerrain,
  offsetLatLng,
  sampleGrid,
  tilesFor,
  worldPixel,
} from "@/components/halisia/model-lab/site/context-terrain";
import type { SiteTerrain } from "@/components/halisia/model-lab/site/site-terrain";
import { buildingHeightM, buildingHeightSummary } from "@/lib/site-context";
import { needsAlpha, withJpegTextures } from "@/lib/compress";
import {
  FINISHES,
  LIGHTS,
  finishUrls,
} from "@/components/halisia/model-lab/site/material-catalogue";
import {
  COMPACT_FACTOR,
  estimateMb,
  FILM_PRESETS,
} from "@/components/halisia/model-lab/site/sim-export";
import { interactive3dHtml } from "@/lib/interactive-3d";

const LAT = -1.3197;
const LNG = 36.7076;

/** A fake Terrarium tile: 1600 m at the site, rising 0.5 m per pixel eastwards. */
function rampTile(tx: number): Uint8ClampedArray {
  const g0 = worldPixel(LAT, LNG, 14).x;
  const d = new Uint8ClampedArray(256 * 256 * 4);
  for (let y = 0; y < 256; y++)
    for (let x = 0; x < 256; x++) {
      const h = 1600 + (tx * 256 + x - g0) * 0.5;
      const v = h + 32768;
      const o = (y * 256 + x) * 4;
      d[o] = Math.floor(v / 256);
      d[o + 1] = Math.floor(v % 256);
      d[o + 2] = Math.min(255, Math.round((v % 1) * 256));
      d[o + 3] = 255;
    }
  return d;
}

describe("Terrarium decoding and tile maths", () => {
  it("decodes the standard formula", () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(134, 64, 128)).toBeCloseTo(1600.5);
  });
  it("moves points the right way in metres", () => {
    const p = offsetLatLng(LAT, LNG, 1000, 1000);
    expect(p.lat).toBeLessThan(LAT);
    expect(p.lng).toBeGreaterThan(LNG);
  });
  it("puts pixels east and south as x and y grow", () => {
    const a = worldPixel(LAT, LNG, 14);
    const b = worldPixel(LAT - 0.01, LNG + 0.01, 14);
    expect(b.x).toBeGreaterThan(a.x);
    expect(b.y).toBeGreaterThan(a.y);
  });
  it("needs only a few tiles for 1.6 km at zoom 14", () => {
    const t = tilesFor(LAT, LNG, 1600, 14);
    expect(t.length).toBeGreaterThanOrEqual(1);
    expect(t.length).toBeLessThanOrEqual(4);
  });
});

describe("context terrain", () => {
  it("samples, levels to the plot and loads through an injected fetcher", async () => {
    const ct = await loadContextTerrain(LAT, LNG, 100, async (_z, x) => rampTile(x), 1600, 33, 14);
    expect(ct).not.toBeNull();
    const h = ct!.heights;
    expect(h).toHaveLength(33);
    // Rises eastwards, and the plot square averages about zero.
    expect(h[16][32]).toBeGreaterThan(h[16][0]);
    expect(Math.abs(h[16][16])).toBeLessThan(15);
    expect(ct!.reliefM).toBeGreaterThan(50);
  });
  it("gives up when a tile is missing or the data is nonsense", async () => {
    expect(await loadContextTerrain(LAT, LNG, 100, async () => null, 1600, 9, 14)).toBeNull();
    const zero = new Uint8ClampedArray(256 * 256 * 4);
    expect(await loadContextTerrain(LAT, LNG, 100, async () => zero, 1600, 9, 14)).toBeNull();
  });
  it("returns null from sampleGrid without tiles", () => {
    expect(sampleGrid(LAT, LNG, 1600, 5, 14, [])).toBeNull();
  });
  it("levels a grid so the centre square averages zero", () => {
    const g = [
      [10, 10, 10],
      [10, 20, 10],
      [10, 10, 10],
    ];
    const c = levelToPlot(g, 200, 10);
    expect(c.heights[1][1]).toBe(0);
    expect(c.reliefM).toBe(10);
  });
});

describe("groundAtFactory", () => {
  const plot: SiteTerrain = {
    kind: "terrain",
    n: 2,
    spanM: 200,
    heights: [
      [1, 1],
      [1, 1],
    ],
    meanM: 0,
    reliefM: 0,
    dataset: "test",
    resolution: "30 m",
  };
  const ctx = {
    spanM: 1600,
    n: 2,
    heights: [
      [10, 10],
      [10, 10],
    ],
    reliefM: 0,
  };
  it("uses the plot inside, the surroundings outside, blended between", () => {
    const g = groundAtFactory(plot, ctx, 1, 30);
    expect(g(0, 0)).toBe(1);
    expect(g(100, 0)).toBe(1);
    expect(g(500, 0)).toBe(10);
    const mid = g(115, 0);
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(10);
  });
  it("exaggerates only the surroundings, within limits", () => {
    expect(groundAtFactory(plot, ctx, 2)(500, 0)).toBe(20);
    expect(groundAtFactory(plot, ctx, 2)(0, 0)).toBe(1);
    expect(groundAtFactory(plot, ctx, 99)(500, 0)).toBe(40);
  });
  it("falls back to the plot alone", () => {
    expect(groundAtFactory(plot, null)(500, 0)).toBe(1);
  });
});

describe("neighbour heights", () => {
  it("estimates multi-storey building types and keeps houses single storey", () => {
    expect(buildingHeightM({ building: "apartments" })).toEqual({ heightM: 12, source: "type" });
    expect(buildingHeightM({ building: "house" })).toEqual({ heightM: 3, source: "default" });
    expect(buildingHeightM({ building: "apartments", "building:levels": "8" })).toEqual({
      heightM: 24,
      source: "levels",
    });
  });
  it("never counts an estimate as recorded", () => {
    const b = (heightSource: "height" | "levels" | "type" | "default") => ({
      id: 1,
      ring: [],
      heightM: 3,
      heightSource,
    });
    expect(buildingHeightSummary([b("height"), b("type"), b("default")])).toEqual({
      total: 3,
      recorded: 1,
      defaulted: 2,
    });
  });
});

describe("compression", () => {
  it("keeps PNG for textures that need transparency", () => {
    expect(needsAlpha(new THREE.MeshStandardMaterial({ transparent: true }))).toBe(true);
    expect(needsAlpha(new THREE.MeshStandardMaterial({ alphaTest: 0.5 }))).toBe(true);
    expect(needsAlpha(new THREE.MeshStandardMaterial())).toBe(false);
  });
  it("marks opaque textures as JPEG only during the export", async () => {
    const opaque = new THREE.Texture();
    const clear = new THREE.Texture();
    const root = new THREE.Group();
    root.add(
      new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: opaque })),
    );
    root.add(
      new THREE.Mesh(
        new THREE.BoxGeometry(),
        new THREE.MeshStandardMaterial({ map: clear, transparent: true }),
      ),
    );
    const seen: unknown[] = [];
    const { switched } = await withJpegTextures(root, async () => {
      seen.push(opaque.userData.mimeType, clear.userData.mimeType);
      return 1;
    });
    expect(switched).toBe(1);
    expect(seen).toEqual(["image/jpeg", undefined]);
    expect(opaque.userData.mimeType).toBeUndefined();
  });
  it("halves film sizes in compact mode", () => {
    const p = FILM_PRESETS[0];
    const compact = { ...p, bitrate: Math.round(p.bitrate * COMPACT_FACTOR) };
    expect(estimateMb(compact, 35)).toBeLessThan(estimateMb(p, 35) * 0.6);
  });
  it("lets the interactive page unpack a gzipped model", () => {
    const html = interactive3dHtml({ title: "x", glbBase64: "AA==", gzipped: true });
    expect(html).toContain('DecompressionStream("gzip")');
    expect(html).toContain("if (true)");
  });
});

describe("finishes catalogue", () => {
  it("covers walls, floors and roofs with sane material values", () => {
    for (const g of ["Walls", "Floors", "Roofs"])
      expect(FINISHES.some((f) => f.group === g)).toBe(true);
    for (const f of FINISHES) {
      expect(f.roughness).toBeGreaterThanOrEqual(0);
      expect(f.roughness).toBeLessThanOrEqual(1);
      expect(f.tileM).toBeGreaterThan(0);
      expect(!!f.polyhaven || !!f.procedural).toBe(true);
    }
    expect(new Set(FINISHES.map((f) => f.key)).size).toBe(FINISHES.length);
  });
  it("builds Poly Haven 1k URLs, including the odd brick file name", () => {
    const brick = FINISHES.find((f) => f.key === "brick")!;
    expect(finishUrls(brick).map).toBe(
      "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/brick_wall_001/brick_wall_001_diffuse_1k.jpg",
    );
    const marble = FINISHES.find((f) => f.key === "marble")!;
    expect(finishUrls(marble).map).toMatch(/marble_01_diff_1k\.jpg$/);
    expect(finishUrls(FINISHES.find((f) => f.procedural)!)).toEqual({});
  });
  it("offers daylight, evening and spot lighting", () => {
    expect(new Set(LIGHTS.map((l) => l.kind))).toEqual(new Set(["sun", "lamp", "spot"]));
  });
});
