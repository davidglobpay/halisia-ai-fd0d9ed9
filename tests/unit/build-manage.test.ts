import { describe, expect, it } from "vitest";
import {
  buildProgress,
  HANDOVER_PACK,
  handoverTaskKey,
  nextDue,
  snags,
  TYPICAL_MAINTENANCE,
  variations,
  type MilestoneLike,
} from "@/lib/build-manage";
import { resolveSteps } from "@/lib/journey";

const m = (
  share: number,
  amount: number,
  status: MilestoneLike["status"],
  progress = 0,
): MilestoneLike => ({
  share_pct: share,
  amount_kes: amount,
  status,
  progress_pct: progress,
});

describe("buildProgress", () => {
  it("weights progress by each stage's share", () => {
    const p = buildProgress([m(10, 100, "paid"), m(90, 900, "in_progress", 50)], 10);
    expect(p.progressPct).toBe(55);
    expect(p.stagesDone).toBe(1);
  });

  it("reports net paid, retention held and certified-but-unpaid", () => {
    const p = buildProgress([m(50, 1000, "paid"), m(50, 1000, "certified")], 10);
    expect(p.retentionHeld).toBe(100);
    expect(p.paid).toBe(900);
    expect(p.certifiedUnpaid).toBe(900);
    expect(p.allPaid).toBe(false);
  });

  it("falls back to equal weights when shares are missing", () => {
    const p = buildProgress(
      [
        { share_pct: null, amount_kes: null, status: "completed", progress_pct: 0 },
        { share_pct: null, amount_kes: null, status: "planned", progress_pct: 0 },
      ],
      0,
    );
    expect(p.progressPct).toBe(50);
  });

  it("is empty without stages", () => {
    expect(buildProgress([], 10)).toMatchObject({ progressPct: 0, stages: 0, allPaid: false });
  });

  it("knows when every stage is paid", () => {
    expect(buildProgress([m(100, 10, "paid")], 5).allPaid).toBe(true);
  });
});

describe("variations and snags", () => {
  const logs = [
    { kind: "variation" as const, cost_change_kes: 50_000, closed: true },
    { kind: "variation" as const, cost_change_kes: -10_000, closed: true },
    { kind: "variation" as const, cost_change_kes: 20_000, closed: false },
    { kind: "snag" as const, cost_change_kes: null, closed: true },
    { kind: "snag" as const, cost_change_kes: null, closed: false },
    { kind: "progress" as const, cost_change_kes: null, closed: false },
  ];
  it("adds approved variations to the contract and keeps pending apart", () => {
    expect(variations(logs)).toEqual({ approved: 40_000, pending: 20_000, count: 3 });
  });
  it("counts open and fixed snags", () => {
    expect(snags(logs)).toEqual({ open: 1, closed: 1, cleared: false });
    expect(snags(logs.filter((l) => !(l.kind === "snag" && !l.closed))).cleared).toBe(true);
    expect(snags([]).cleared).toBe(false);
  });
});

describe("nextDue", () => {
  const today = new Date("2026-12-08T09:00:00Z");
  it("is 'never' until a date is recorded", () => {
    expect(nextDue(null, 6, today).state).toBe("never");
  });
  it("adds whole months and clamps to the month end", () => {
    expect(nextDue("2026-01-31", 1, today).dueOn).toBe("2026-02-28");
    expect(nextDue("2026-06-08", 6, today)).toMatchObject({
      dueOn: "2026-12-08",
      daysLeft: 0,
      state: "soon",
    });
  });
  it("flags overdue and upcoming items", () => {
    expect(nextDue("2025-12-01", 12, today)).toMatchObject({ state: "overdue", daysLeft: -7 });
    expect(nextDue("2026-12-01", 12, today).state).toBe("ok");
  });
});

describe("templates", () => {
  it("have unique items with sensible intervals", () => {
    const items = TYPICAL_MAINTENANCE.map((t) => t.item);
    expect(new Set(items).size).toBe(items.length);
    for (const t of TYPICAL_MAINTENANCE) expect(t.interval_months).toBeGreaterThanOrEqual(1);
  });
  it("store handover items under keys the task table accepts", () => {
    for (const d of HANDOVER_PACK) expect(handoverTaskKey(d.key)).toMatch(/^[a-z0-9_]{2,60}$/);
  });
});

describe("journey ticks from build and management", () => {
  it("closes payments, snagging, the handover pack and maintenance", () => {
    const base = { hasPlace: false, savedReports: 0, listings: 0, financing: 0, bids: 0 };
    const st = resolveSteps(new Map(), {
      ...base,
      stagesPaid: 1,
      snagsCleared: 1,
      handoverPack: 1,
      maintenancePlan: 3,
    });
    for (const k of ["build_payments", "handover_snagging", "handover_pack", "manage_maintenance"])
      expect(st.get(k)?.status).toBe("done");
  });
});
