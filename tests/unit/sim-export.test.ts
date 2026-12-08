import { describe, expect, it } from "vitest";
import { avcCodecs, box, muxMp4, readBoxes, SPHERICAL_UUID } from "@/lib/mp4-mux";
import {
  bytesToBase64,
  escapeHtml,
  interactive3dHtml,
  MODEL_VIEWER_SRC,
} from "@/lib/interactive-3d";
import {
  estimateMb,
  FILM_PRESETS,
  fovFor,
  frameCount,
  headingOf,
} from "@/components/halisia/model-lab/site/sim-export";
import {
  BASE,
  DEFAULT_LIGHTING,
  featureSpots,
  kelvinToRgb,
  layerIntensity,
  lightBudget,
  lightsOn,
  withTheme,
} from "@/components/halisia/model-lab/site/lighting-rig";

const avcC = new Uint8Array([1, 0x64, 0, 0x28, 0xff, 0xe1, 0, 0]);
const samples = [
  { data: new Uint8Array([0, 0, 0, 2, 0x65, 0x88]), key: true },
  { data: new Uint8Array([0, 0, 0, 1, 0x41]), key: false },
  { data: new Uint8Array([0, 0, 0, 1, 0x41]), key: false },
];
const u32 = (b: Uint8Array, o: number) =>
  ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const find = (b: Uint8Array, path: string[]) => {
  let from = 0;
  let to = b.length;
  let hit: { type: string; start: number; size: number } | undefined;
  for (const t of path) {
    hit = readBoxes(b, from, to).find((x) => x.type === t);
    if (!hit) return undefined;
    // Containers start their children after the 8-byte header (stsd/avc1 handled by callers).
    from = hit.start + 8;
    to = hit.start + hit.size;
  }
  return hit;
};

describe("muxMp4", () => {
  const mp4 = muxMp4({ width: 1920, height: 1080, fps: 30, avcC, samples });

  it("writes ftyp, mdat and moov in that order with consistent sizes", () => {
    const top = readBoxes(mp4);
    expect(top.map((b) => b.type)).toEqual(["ftyp", "mdat", "moov"]);
    expect(top.reduce((s, b) => s + b.size, 0)).toBe(mp4.length);
  });

  it("points the chunk offset at the first sample's bytes", () => {
    const stco = find(mp4, ["moov", "trak", "mdia", "minf", "stbl", "stco"])!;
    const offset = u32(mp4, stco.start + 16);
    expect([...mp4.subarray(offset, offset + 6)]).toEqual([...samples[0].data]);
  });

  it("records sample count, sizes and key frames", () => {
    const stsz = find(mp4, ["moov", "trak", "mdia", "minf", "stbl", "stsz"])!;
    expect(u32(mp4, stsz.start + 16)).toBe(3);
    expect(u32(mp4, stsz.start + 20)).toBe(6);
    const stss = find(mp4, ["moov", "trak", "mdia", "minf", "stbl", "stss"])!;
    expect(u32(mp4, stss.start + 12)).toBe(1);
    expect(u32(mp4, stss.start + 16)).toBe(1);
  });

  it("gives a duration of frames / fps", () => {
    const mvhd = find(mp4, ["moov", "mvhd"])!;
    expect(u32(mp4, mvhd.start + 20)).toBe(1000); // timescale
    expect(u32(mp4, mvhd.start + 24)).toBe(100); // 3 frames at 30 fps = 100 ms
    const tkhd = find(mp4, ["moov", "trak", "tkhd"])!;
    expect(u32(mp4, tkhd.start + 84) >>> 16).toBe(1920);
    expect(u32(mp4, tkhd.start + 88) >>> 16).toBe(1080);
  });

  it("adds 360° metadata only when asked", () => {
    const has = (b: Uint8Array, s: string) => new TextDecoder().decode(b).includes(s);
    expect(has(mp4, "GSpherical")).toBe(false);
    const vr = muxMp4({ width: 4096, height: 2048, fps: 30, avcC, samples, spherical: true });
    const uuid = find(vr, ["moov", "trak", "uuid"])!;
    expect([...vr.subarray(uuid.start + 8, uuid.start + 24)]).toEqual(SPHERICAL_UUID);
    expect(has(vr, "<GSpherical:ProjectionType>equirectangular")).toBe(true);
    for (const t of ["st3d", "sv3d", "proj", "equi"]) expect(has(vr, t)).toBe(true);
    expect(readBoxes(vr).reduce((s, b) => s + b.size, 0)).toBe(vr.length);
  });

  it("refuses an empty film or one that does not start on a key frame", () => {
    expect(() => muxMp4({ width: 2, height: 2, fps: 30, avcC, samples: [] })).toThrow();
    expect(() =>
      muxMp4({ width: 2, height: 2, fps: 30, avcC, samples: samples.slice(1) }),
    ).toThrow();
  });

  it("builds boxes with a correct header", () => {
    const b = box("free", [1, 2, 3]);
    expect(b.length).toBe(11);
    expect(u32(b, 0)).toBe(11);
  });
});

describe("avcCodecs", () => {
  it("picks H.264 levels that fit the frame size", () => {
    expect(avcCodecs(1920, 1080, 30)[0]).toBe("avc1.640028");
    expect(avcCodecs(1080, 1920, 30)[0]).toBe("avc1.640028");
    expect(avcCodecs(3840, 2160, 30)[0]).toBe("avc1.640033");
    expect(avcCodecs(4096, 2048, 30)[0]).toBe("avc1.640033");
    expect(avcCodecs(1920, 1080, 30)).toHaveLength(3);
  });
});

describe("film framing", () => {
  it("keeps the tour's lens on wide frames and opens it up on tall ones", () => {
    expect(fovFor(16 / 9, 50)).toBe(50);
    expect(fovFor(1, 50)).toBeGreaterThan(50);
    expect(fovFor(9 / 16, 50)).toBeGreaterThan(fovFor(1, 50));
    expect(fovFor(9 / 16, 50)).toBeLessThanOrEqual(78);
  });
  it("counts frames and sizes", () => {
    expect(frameCount(35)).toBe(1050);
    expect(estimateMb(FILM_PRESETS[0], 35)).toBe(53);
  });
  it("centres the 360° frame on the direction of travel", () => {
    expect(headingOf(0, -1)).toBeCloseTo(0);
    expect(headingOf(1, 0)).toBeCloseTo(Math.PI / 2);
  });
  it("offers landscape, vertical, square and 360° presets", () => {
    const shapes = FILM_PRESETS.map((p) => p.width / p.height);
    expect(shapes.some((a) => a > 1.7)).toBe(true);
    expect(shapes.some((a) => a < 0.6)).toBe(true);
    expect(shapes.some((a) => a === 1)).toBe(true);
    expect(FILM_PRESETS.find((p) => p.vr)?.width).toBe(4096);
  });
});

describe("lighting", () => {
  it("turns colour temperature into warm-to-cool RGB", () => {
    const warm = kelvinToRgb(2700);
    const cool = kelvinToRgb(6500);
    expect(warm.r).toBe(1);
    expect(warm.b).toBeLessThan(cool.b);
    expect(cool.b).toBeGreaterThan(0.9);
  });

  it("switches on by mode and time of day", () => {
    expect(lightsOn(DEFAULT_LIGHTING, false)).toBe(false);
    expect(lightsOn(DEFAULT_LIGHTING, true)).toBe(true);
    expect(lightsOn({ ...DEFAULT_LIGHTING, mode: "on" }, false)).toBe(true);
    expect(lightsOn({ ...DEFAULT_LIGHTING, mode: "off" }, true)).toBe(false);
  });

  it("scales each layer by its dimmer and the master", () => {
    const s = { ...DEFAULT_LIGHTING, mode: "on" as const, master: 0.5 };
    expect(layerIntensity(s, "direct", false)).toBeCloseTo(BASE.direct * 0.5);
    const dim = { ...s, layers: { ...s.layers, task: { on: true, level: 2 } } };
    expect(layerIntensity(dim, "task", false)).toBeCloseTo(BASE.task);
    const off = { ...s, layers: { ...s.layers, feature: { on: false, level: 1 } } };
    expect(layerIntensity(off, "feature", false)).toBe(0);
    expect(layerIntensity({ ...s, master: 9 }, "ambient", false)).toBeCloseTo(BASE.ambient * 2);
  });

  it("applies themes and keeps a custom feature colour", () => {
    expect(withTheme(DEFAULT_LIGHTING, "daylight")).toMatchObject({
      kelvin: 5000,
      theme: "daylight",
    });
    const custom = withTheme({ ...DEFAULT_LIGHTING, feature: "#123456" }, "custom");
    expect(custom.feature).toBe("#123456");
  });

  it("gives phones fewer real lights", () => {
    const p = lightBudget(true);
    const d = lightBudget(false);
    expect(p.direct + p.task + p.feature).toBeLessThan(d.direct + d.task + d.feature);
  });

  it("places wall-wash spots in the living room and uplights at the front", () => {
    const spots = featureSpots(
      {
        rooms: [
          { name: "Bedroom 1", x0: -5, x1: 0, z0: -4, z1: 0, level: 0 },
          { name: "Living room", x0: 0, x1: 6, z0: -4, z1: 0, level: 0 },
        ],
        outlines: [],
        lengthM: 12,
        widthM: 8,
        heightM: 4,
      },
      0,
      2.5,
    );
    const inside = spots.filter((s) => s.where === "inside");
    expect(inside).toHaveLength(2);
    for (const s of inside) expect(s.pos[0]).toBeGreaterThan(0);
    expect(spots.filter((s) => s.where === "outside").length).toBe(4);
    for (const s of spots.filter((x) => x.where === "outside")) expect(s.pos[2]).toBeGreaterThan(4);
  });
});

describe("interactive 3D page", () => {
  it("escapes text and embeds the model for AR-capable viewing", () => {
    const html = interactive3dHtml({
      title: 'House <script>"x"</script>',
      glbBase64: bytesToBase64(new Uint8Array([1, 2, 3])),
      liveUrl: "https://halisia-ai.lovable.app/model-lab?type=site",
    });
    expect(html).toContain(MODEL_VIEWER_SRC);
    expect(html).toContain('ar-modes="webxr scene-viewer quick-look"');
    expect(html).toContain("AQID");
    expect(html).not.toContain('<script>"x"');
    expect(html).toContain("Open the live 3D, AR and VR view");
  });
  it("drops a non-https live link", () => {
    const html = interactive3dHtml({ title: "x", glbBase64: "", liveUrl: "javascript:alert(1)" });
    expect(html).not.toContain("javascript:");
  });
  it("escapes all five HTML characters", () => {
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });
});
