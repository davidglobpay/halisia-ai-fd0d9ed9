import { it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  architectBrief,
  buildDrawingDxf,
  drawingChecks,
  drawingQuantities,
} from "@/lib/dxf-architectural-drawings";
import type { DrawingSetInput } from "@/lib/pdf-architectural-drawings";
import houses from "../fixtures/site-houses.json";

it("writes the fixture drawing sets", () => {
  mkdirSync("out/dxf", { recursive: true });
  for (const k of Object.keys(houses) as Array<keyof typeof houses>) {
    const o = {
      ...(houses[k] as unknown as Omit<DrawingSetInput, "title" | "place" | "issued">),
      title: `Fixture ${k}`,
      place: "-1.583568, 36.918865",
      issued: "30 Dec 2026",
    } as DrawingSetInput;
    writeFileSync(`out/dxf/${k}.dxf`, buildDrawingDxf(o));
    writeFileSync(
      `out/dxf/${k}-plot.dxf`,
      buildDrawingDxf({
        ...o,
        plot: {
          widthM: 15.24,
          depthM: 30.48,
          rotationDeg: k === "c40" ? 20 : 0,
          houseX: 0,
          houseZ: -3,
          houseRotationDeg: k === "c40" ? 20 : 0,
        },
      }),
    );
    writeFileSync(
      `out/dxf/${k}-brief.txt`,
      architectBrief({
        ...o,
        plot: {
          widthM: 15.24,
          depthM: 30.48,
          rotationDeg: 0,
          houseX: 0,
          houseZ: -3,
          houseRotationDeg: 0,
        },
      }),
    );
    writeFileSync(
      `out/dxf/${k}.json`,
      JSON.stringify({ checks: drawingChecks(o), q: drawingQuantities(o) }, null, 1),
    );
  }
});
