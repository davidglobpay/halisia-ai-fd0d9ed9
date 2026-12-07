import { describe, expect, it } from "vitest";
import { scaleLabel, sessionInit, tableScale, xrSupport } from "@/lib/xr-stage";
import { sceneViewerIntent } from "@/components/halisia/design-studio/studio-export";

describe("table model scale", () => {
  it("fits the chosen radius on the table", () => {
    expect(tableScale(35, 0.35)).toBeCloseTo(0.01, 6);
    expect(scaleLabel(tableScale(35, 0.35))).toBe("1:100");
    expect(scaleLabel(tableScale(175, 0.35))).toBe("1:500");
    expect(scaleLabel(1)).toBe("full size");
  });
  it("never divides by a tiny radius", () => {
    expect(tableScale(0)).toBeCloseTo(0.35, 6);
  });
});

describe("session features", () => {
  it("asks VR for the floor and hands, all optional", () => {
    const v = sessionInit("vr");
    expect(v.requiredFeatures).toBeUndefined();
    expect(v.optionalFeatures).toEqual(expect.arrayContaining(["local-floor", "hand-tracking"]));
  });
  it("asks AR for surface finding and the on-screen panel", () => {
    const overlay = document.createElement("div");
    const a = sessionInit("ar-table", overlay);
    expect(a.optionalFeatures).toEqual(expect.arrayContaining(["hit-test", "dom-overlay"]));
    expect(a.domOverlay?.root).toBe(overlay);
    expect(sessionInit("ar-full").optionalFeatures).not.toContain("dom-overlay");
  });
  it("reports no XR where the browser has none", async () => {
    await expect(xrSupport()).resolves.toEqual({ vr: false, ar: false });
  });
});

describe("Design Studio phone AR", () => {
  it("builds a Scene Viewer link with an absolute model address", () => {
    const href = sceneViewerIntent("/_massing/maridadi-4-bed-villa.glb", "https://halisia.ai");
    expect(href.startsWith("intent://arvr.google.com/scene-viewer/1.0?file=")).toBe(true);
    expect(decodeURIComponent(href)).toContain(
      "https://halisia.ai/_massing/maridadi-4-bed-villa.glb",
    );
    expect(href).toContain("mode=ar_preferred");
  });
});
