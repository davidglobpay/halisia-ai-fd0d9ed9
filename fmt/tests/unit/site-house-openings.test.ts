import { describe, expect, it } from "vitest";

import { buildSiteHouse } from "@/components/halisia/model-lab/site/site-house";
import { DEFAULT_STYLE } from "@/components/halisia/model-lab/site/design-style";

const HABITABLE = /bed|living|lounge|dining|study/i;
const WET = /bath|wc|toilet|shower/i;

describe("masonry house openings meet the National Building Code 2024 numbers", () => {
  for (const typology of ["bedsitter", "1br", "2br", "3br", "4br"])
    for (const windows of ["standard", "large"] as const) {
      it(`${typology}, ${windows} windows`, () => {
        const h = buildSiteHouse({
          structure: "masonry_stone",
          typology,
          floorAreaM2: null,
          style: { ...DEFAULT_STYLE, windows },
        });
        const d = h.drawing;
        expect(d).toBeDefined();
        if (!d) return;
        const ffl = d.floorM;
        for (const w of d.walls)
          for (const op of w.openings) {
            // 165(2)(b): window tops at least 2.1 m above the floor; doors 2.1 m clear.
            expect(op.top - ffl).toBeGreaterThanOrEqual(2.1 - 1e-6);
            if (op.glass) expect(op.top).toBeLessThan(d.wallHeightM - 0.2);
          }
        const glassFor = (r: { x0: number; x1: number; z0: number; z1: number }) => {
          let a = 0;
          const inside = (x: number, z: number) =>
            x >= r.x0 - 0.02 && x <= r.x1 + 0.02 && z >= r.z0 - 0.02 && z <= r.z1 + 0.02;
          for (const w of d.walls)
            for (const op of w.openings) {
              if (!op.glass) continue;
              const k = w.thick / 2 + 0.06;
              const pts =
                w.axis === "x"
                  ? [
                      [op.at, w.at - k],
                      [op.at, w.at + k],
                    ]
                  : [
                      [w.at - k, op.at],
                      [w.at + k, op.at],
                    ];
              if (pts.some(([x, z]) => inside(x, z)))
                a += op.width * (op.top - Math.max(0, op.bottom));
            }
          return a;
        };
        for (const r of h.rooms) {
          const area = (r.x1 - r.x0) * (r.z1 - r.z0);
          // 143(1): glass at least a tenth of a habitable room's floor.
          if (HABITABLE.test(r.name) && !WET.test(r.name))
            expect(glassFor(r), r.name).toBeGreaterThanOrEqual(area / 10 - 1e-6);
          // 301(1): bathroom opening at least 10% of its floor.
          if (WET.test(r.name))
            expect(glassFor(r), r.name).toBeGreaterThanOrEqual(area * 0.1 - 1e-6);
        }
      });
    }
});
