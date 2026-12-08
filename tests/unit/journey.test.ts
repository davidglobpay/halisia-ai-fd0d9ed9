import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  ALL_STEPS,
  currentPhase,
  JOURNEY,
  nextSteps,
  overallProgress,
  phaseOfStep,
  phaseProgress,
  resolveSteps,
  type ProjectSignals,
  type TaskStatus,
} from "@/lib/journey";
import { isMissingTable, savedStepStatuses, type ProjectTask } from "@/lib/project-tasks";

const none: ProjectSignals = {
  hasPlace: false,
  savedReports: 0,
  listings: 0,
  financing: 0,
  bids: 0,
};

describe("journey definition", () => {
  it("runs from land intelligence to management", () => {
    expect(JOURNEY[0].key).toBe("land");
    expect(JOURNEY[JOURNEY.length - 1].key).toBe("manage");
    for (const k of [
      "acquire",
      "finance",
      "team",
      "design",
      "approvals",
      "costing",
      "tender",
      "supply",
      "build",
      "furnish",
      "handover",
    ]) {
      expect(JOURNEY.some((p) => p.key === k)).toBe(true);
    }
  });

  it("has unique step keys that fit the database check", () => {
    const keys = ALL_STEPS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[a-z0-9_]{2,60}$/);
  });

  it("links only to in-app paths", () => {
    for (const s of ALL_STEPS) if (s.tool) expect(s.tool.href).toMatch(/^\/[a-z]/);
  });

  it("finds the phase of a step", () => {
    expect(phaseOfStep("approvals_eia")?.key).toBe("approvals");
  });
});

describe("resolveSteps", () => {
  it("starts every step as to do with no signals", () => {
    const st = resolveSteps(new Map(), none);
    expect([...st.values()].every((s) => s.status === "todo" && !s.detected)).toBe(true);
    expect(overallProgress(st)).toBe(0);
    expect(currentPhase(st).key).toBe("land");
  });

  it("ticks steps from project signals", () => {
    const st = resolveSteps(new Map(), { ...none, hasPlace: true, financing: 1 });
    expect(st.get("land_pick_site")).toMatchObject({ status: "done", detected: true });
    expect(st.get("finance_apply")).toMatchObject({ status: "done", detected: true });
    expect(st.get("tender_bids")!.status).toBe("todo");
  });

  it("lets a saved choice override a detected one", () => {
    const saved = new Map<string, TaskStatus>([["land_pick_site", "doing"]]);
    const st = resolveSteps(saved, { ...none, hasPlace: true });
    expect(st.get("land_pick_site")).toMatchObject({ status: "doing", detected: false });
  });
});

describe("progress", () => {
  it("ignores optional steps when judging a phase complete", () => {
    const saved = new Map<string, TaskStatus>([
      ["land_pick_site", "done"],
      ["land_passport", "done"],
      ["land_site_visit", "skipped"],
    ]);
    const st = resolveSteps(saved, none);
    const land = phaseProgress(st).find((p) => p.phase.key === "land")!;
    expect(land).toMatchObject({ done: 3, total: 3, complete: true });
    expect(currentPhase(st).key).toBe("acquire");
  });

  it("reaches 100% when every required step is closed", () => {
    const saved = new Map<string, TaskStatus>(
      ALL_STEPS.filter((s) => !s.optional).map((s) => [s.key, "done"]),
    );
    const st = resolveSteps(saved, none);
    expect(overallProgress(st)).toBe(1);
    expect(currentPhase(st).key).toBe("manage");
    expect(nextSteps(st)).toEqual([]);
  });
});

describe("nextSteps", () => {
  it("puts in-progress work first, then open steps in order", () => {
    const saved = new Map<string, TaskStatus>([["design_concept", "doing"]]);
    const next = nextSteps(resolveSteps(saved, none)).map((s) => s.step.key);
    expect(next).toEqual(["design_concept", "land_pick_site", "land_passport"]);
  });

  it("skips steps waiting on others and optional steps", () => {
    const saved = new Map<string, TaskStatus>([["land_pick_site", "waiting"]]);
    const next = nextSteps(resolveSteps(saved, none), 5).map((s) => s.step.key);
    expect(next).not.toContain("land_pick_site");
    expect(next).not.toContain("land_compare");
  });
});

describe("project task rows", () => {
  it("maps saved template rows and ignores custom tasks", () => {
    const row = (step_key: string | null, status: TaskStatus) =>
      ({ step_key, status, title: step_key ? null : "x" }) as ProjectTask;
    const m = savedStepStatuses([row("land_passport", "done"), row(null, "doing")]);
    expect([...m.entries()]).toEqual([["land_passport", "done"]]);
  });

  it("recognises a database without the journey table", () => {
    expect(isMissingTable({ code: "42P01" })).toBe(true);
    expect(isMissingTable({ code: "PGRST205" })).toBe(true);
    expect(
      isMissingTable({
        message: "Could not find the table 'public.project_tasks' in the schema cache",
      }),
    ).toBe(true);
    expect(isMissingTable({ code: "42501", message: "permission denied" })).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });
});
