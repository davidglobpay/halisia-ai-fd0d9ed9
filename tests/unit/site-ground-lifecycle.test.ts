import { readFileSync } from "node:fs";
import * as ts from "typescript";
import { Group, Object3D } from "three";
import { describe, expect, it, vi } from "vitest";

// Execute the viewer's actual effect callbacks in declaration order, without
// WebGL or provider calls. This catches a replacement apron losing its offset.
const source = readFileSync(
  "src/components/halisia/model-lab/site/site-viewer.internal.tsx",
  "utf8",
);
const ast = ts.createSourceFile(
  "viewer.tsx",
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const effects: Array<{ deps: string[]; callback: string }> = [];
function visit(node: ts.Node) {
  if (
    ts.isCallExpression(node) &&
    node.expression.getText(ast) === "useEffect" &&
    node.arguments[0] &&
    node.arguments[1] &&
    ts.isArrayLiteralExpression(node.arguments[1])
  ) {
    const callback = node.arguments[0].getText(ast);
    if (callback.includes("buildGround(") || callback.includes("buildContextGround(")) {
      effects.push({
        deps: node.arguments[1].elements.map((d) => d.getText(ast)),
        callback: ts.transpileModule(`const effect = ${callback};`, {
          compilerOptions: { target: ts.ScriptTarget.ES2022 },
        }).outputText,
      });
    }
  }
  ts.forEachChild(node, visit);
}
visit(ast);

function harness() {
  const engine = {
    scene: new Group(),
    ground: null as Group | null,
    context: null as Group | null,
  };
  const state: Record<string, unknown> = {
    terrain: { heights: [[10, 12]] },
    contextTerrain: { heights: [[-20, 8]] },
    contextImagery: null,
    relief: 1,
    ctxStyle: "real",
    imagery: "loading",
  };
  const previous = new Map<string, unknown>();
  const buildGround = vi.fn(() => {
    const group = new Group();
    const apron = new Object3D();
    apron.name = "apron";
    apron.position.y = 9.7;
    group.add(apron);
    return group;
  });
  function render(patch: Record<string, unknown> = {}) {
    Object.assign(state, patch);
    for (const effect of effects) {
      if (effect.deps.some((d) => !previous.has(d) || previous.get(d) !== state[d])) {
        const scope = {
          ...state,
          eng: { current: engine },
          buildGround,
          buildContextGround: () => new Group(),
          disposeSubtree: vi.fn(),
          placeHouse: vi.fn(),
          stacked: false,
        };
        const run = new Function(...Object.keys(scope), `${effect.callback}\nreturn effect;`)(
          ...Object.values(scope),
        );
        run();
      }
    }
    for (const key of Object.keys(state)) previous.set(key, state[key]);
  }
  return { engine, render, buildGround };
}

describe("surrounding valleys stay above the flat apron", () => {
  it.each([
    ["initial terrain", {}],
    ["site imagery finishing", { imagery: { tint: 0 } }],
    ["model surroundings", { ctxStyle: "model" }],
    ["photographed surroundings", { ctxStyle: "real", imagery: { tint: 1 } }],
  ])("keeps a newly built apron below the valley after %s", (_label, patch) => {
    expect(effects).toHaveLength(2);
    const h = harness();
    h.render();
    h.render(patch);
    expect(h.buildGround).toHaveBeenCalled();
    expect(h.engine.ground?.getObjectByName("apron")?.position.y).toBeLessThanOrEqual(-22);
  });

  it("lowers the existing apron when context terrain arrives later", () => {
    const h = harness();
    h.render({ contextTerrain: null });
    expect(h.engine.ground?.getObjectByName("apron")?.position.y).toBe(9.7);
    h.render({ contextTerrain: { heights: [[-20, 8]] } });
    expect(h.engine.ground?.getObjectByName("apron")?.position.y).toBe(-22);
  });

  it("keeps exaggerated valleys visible on a relief-only update", () => {
    const h = harness();
    h.render();
    h.render({ relief: 3 });
    expect(h.engine.ground?.getObjectByName("apron")?.position.y).toBe(-62);
  });
});
