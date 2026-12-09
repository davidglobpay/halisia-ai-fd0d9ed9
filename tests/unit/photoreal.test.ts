import { describe, expect, it } from "vitest";
import {
  lensFor,
  minutesLeft,
  PHOTOREAL_QUALITIES,
  PHOTOREAL_SIZES,
} from "@/components/halisia/model-lab/site/photoreal";

describe("photoreal settings", () => {
  it("raises samples and bounces with quality", () => {
    const [a, b, c] = PHOTOREAL_QUALITIES;
    expect(a.samples).toBeLessThan(b.samples);
    expect(b.samples).toBeLessThan(c.samples);
    expect(a.bounces).toBeLessThan(c.bounces);
  });
  it("offers landscape, 4K, square and vertical frames", () => {
    const shapes = PHOTOREAL_SIZES.map((s) => s.width / s.height);
    expect(shapes.some((a) => a > 1.7)).toBe(true);
    expect(shapes.some((a) => a === 1)).toBe(true);
    expect(shapes.some((a) => a < 0.6)).toBe(true);
    expect(PHOTOREAL_SIZES.find((s) => s.key === "4k")?.width).toBe(3840);
  });
  it("uses a shallow film lens focused on the subject, or deep focus", () => {
    expect(lensFor(12, true)).toEqual({ fStop: 2.8, focusDistance: 12 });
    expect(lensFor(12, false).fStop).toBe(16);
    expect(lensFor(0.1, true).focusDistance).toBe(0.5);
  });
  it("estimates the time left from the measured rate", () => {
    expect(minutesLeft(60, 256, 1)).toBe(3);
    expect(minutesLeft(256, 256, 1)).toBeNull();
    expect(minutesLeft(10, 256, 0)).toBeNull();
    expect(minutesLeft(250, 256, 10)).toBe(1);
  });
});

describe("vendored path tracer", () => {
  it("exports the classes the app uses", async () => {
    const m = await import("@/vendor/three-gpu-pathtracer/index.js");
    expect(typeof m.WebGLPathTracer).toBe("function");
    expect(typeof m.PhysicalCamera).toBe("function");
    const cam = new m.PhysicalCamera(50, 1, 0.1, 100);
    cam.fStop = 2.8;
    expect(cam.fStop).toBe(2.8);
  });
});

describe("objects the path tracer cannot read", () => {
  it("hides custom-shader meshes, points and lines but keeps normal meshes", async () => {
    const THREE = await import("three");
    const { unsupportedForTracing } = await import("@/components/halisia/model-lab/site/photoreal");
    const box = new THREE.BoxGeometry();
    expect(unsupportedForTracing(new THREE.Mesh(box, new THREE.MeshStandardMaterial()))).toBe(
      false,
    );
    expect(unsupportedForTracing(new THREE.Mesh(box, new THREE.MeshBasicMaterial()))).toBe(false);
    expect(unsupportedForTracing(new THREE.Mesh(box, new THREE.ShaderMaterial()))).toBe(true);
    expect(unsupportedForTracing(new THREE.Points(box))).toBe(true);
    expect(unsupportedForTracing(new THREE.Line(box))).toBe(true);
    expect(unsupportedForTracing(new THREE.Group())).toBe(false);
  });
});

describe("path tracing sky", () => {
  it("is bluer overhead and darker below than the haze", async () => {
    const THREE = await import("three");
    const { skyColours } = await import("@/components/halisia/model-lab/site/photoreal");
    const haze = new THREE.Color(0xc9d7e3);
    const { top, bottom } = skyColours(haze);
    expect(top.b).toBeGreaterThan(top.r);
    expect(bottom.r).toBeLessThan(haze.r);
    expect(skyColours(null).top.b).toBeGreaterThan(0);
  });
});
