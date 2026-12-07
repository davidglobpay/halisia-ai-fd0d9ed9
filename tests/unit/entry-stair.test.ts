import { describe, expect, it } from "vitest";
import {
  LANDING_TOP_M,
  feetOnEntry,
  planStair,
  walkStart,
  type Entry,
} from "@/components/halisia/model-lab/site/entry-stair";

const front: Entry = { x: 2, z: 5, dx: 0, dz: 1 };

describe("planStair", () => {
  it("needs no stair for a small step", () => {
    expect(planStair(0.15)).toBeNull();
    expect(planStair(Number.NaN)).toBeNull();
  });
  it("keeps every riser at or under 175 mm", () => {
    const p = planStair(1.0)!;
    expect(p.steps).toBe(6);
    expect(p.riserM).toBeCloseTo(1 / 6, 5);
    expect(p.riserM).toBeLessThanOrEqual(0.175);
    expect(p.runM).toBeCloseTo(6 * 0.28, 5);
  });
});

describe("feetOnEntry", () => {
  const plan = planStair(1.0)!;
  const floorY = 10;
  it("stands on the door step at floor level", () => {
    expect(feetOnEntry(front, plan, floorY, 2, 4.8)).toBeCloseTo(floorY + LANDING_TOP_M, 5);
  });
  it("goes down one riser per tread", () => {
    expect(feetOnEntry(front, plan, floorY, 2, 5.1)).toBeCloseTo(
      floorY + LANDING_TOP_M - plan.riserM,
      5,
    );
    expect(feetOnEntry(front, plan, floorY, 2, 5 + plan.runM - 0.01)).toBeCloseTo(
      floorY + LANDING_TOP_M - 6 * plan.riserM,
      5,
    );
  });
  it("is off the stair to the side or beyond its foot", () => {
    expect(feetOnEntry(front, plan, floorY, 3.5, 5.5)).toBeNull();
    expect(feetOnEntry(front, plan, floorY, 2, 5 + plan.runM + 0.5)).toBeNull();
  });
  it("still has the door step when no stair is needed", () => {
    expect(feetOnEntry(front, null, floorY, 2, 4.8)).toBeCloseTo(floorY + LANDING_TOP_M, 5);
    expect(feetOnEntry(front, null, floorY, 2, 5.5)).toBeNull();
  });
});

describe("walkStart", () => {
  it("stands beyond the foot of the stair, facing the door", () => {
    const plan = planStair(1.0)!;
    const w = walkStart(front, plan);
    expect(w.x).toBeCloseTo(2, 5);
    expect(w.z).toBeCloseTo(5 + plan.runM + 1.6, 5);
    // Walk camera looks along (-sin yaw, -cos yaw): back toward the house (-z).
    expect(-Math.sin(w.yaw)).toBeCloseTo(0, 5);
    expect(-Math.cos(w.yaw)).toBeCloseTo(-1, 5);
  });
  it("faces +x for a door on the west side", () => {
    const w = walkStart({ x: -5, z: 0, dx: -1, dz: 0 }, null);
    expect(w.x).toBeCloseTo(-6.6, 5);
    expect(-Math.sin(w.yaw)).toBeCloseTo(1, 5);
  });
});
