import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  APPROVAL_KINDS,
  approvalKind,
  blockedBy,
  screenEia,
  stepsFromApprovals,
  stepStatusFor,
  type ApprovalStatus,
} from "@/lib/approvals";
import { ALL_STEPS, resolveSteps, type TaskStatus } from "@/lib/journey";
import { readyDocs } from "@/lib/project-approvals";
import { isMissingTable } from "@/lib/project-tasks";

const none = { hasPlace: false, savedReports: 0, listings: 0, financing: 0, bids: 0 };
const row = (kind: string, status: ApprovalStatus) => ({ kind, status });

describe("approval kinds", () => {
  it("have keys that fit the database check and close real journey steps", () => {
    const steps = new Set(ALL_STEPS.map((s) => s.key));
    for (const k of APPROVAL_KINDS) {
      expect(k.key).toMatch(/^[a-z0-9_]{2,40}$/);
      expect(steps.has(k.stepKey)).toBe(true);
      for (const a of k.after) expect(approvalKind(a)).toBeDefined();
      expect(k.docs.length).toBeGreaterThan(0);
    }
  });
});

describe("journey link", () => {
  it("maps tracker statuses onto steps", () => {
    expect(stepStatusFor("approved")).toBe("done");
    expect(stepStatusFor("not_required")).toBe("skipped");
    expect(stepStatusFor("submitted")).toBe("waiting");
    expect(stepStatusFor("not_started")).toBeNull();
  });

  it("keeps a shared step open until every approval on it is closed", () => {
    const m = stepsFromApprovals([row("building_permit", "approved"), row("fire", "submitted")]);
    expect(m.get("approvals_building_permit")).toBe("waiting");
    const done = stepsFromApprovals([row("building_permit", "approved"), row("fire", "approved")]);
    expect(done.get("approvals_building_permit")).toBe("done");
  });

  it("feeds the journey, with saved choices still winning", () => {
    const linked = {
      statuses: stepsFromApprovals([row("eia", "approved")]),
      via: "approvals tracker",
    };
    const st = resolveSteps(new Map(), none, linked);
    expect(st.get("approvals_eia")).toMatchObject({
      status: "done",
      detected: true,
      via: "approvals tracker",
    });
    const own = resolveSteps(
      new Map<string, TaskStatus>([["approvals_eia", "doing"]]),
      none,
      linked,
    );
    expect(own.get("approvals_eia")).toMatchObject({ status: "doing", detected: false });
  });
});

describe("blockedBy", () => {
  const permit = approvalKind("building_permit")!;
  it("waits on the required EIA but not on optional planning that was never added", () => {
    expect(blockedBy(permit, []).map((k) => k.key)).toEqual(["eia"]);
  });
  it("clears once prerequisites are approved or waived", () => {
    expect(blockedBy(permit, [row("eia", "approved"), row("planning", "not_required")])).toEqual(
      [],
    );
    expect(
      blockedBy(permit, [row("eia", "approved"), row("planning", "submitted")]).map((k) => k.key),
    ).toEqual(["planning"]);
  });
});

describe("screenEia", () => {
  it("flags sensitive sites, large estates and industry as likely high risk", () => {
    expect(screenEia({ use: "home", units: 1, sensitiveArea: true }).category).toBe("high");
    expect(screenEia({ use: "apartments", units: 101, sensitiveArea: false }).category).toBe(
      "high",
    );
    expect(screenEia({ use: "industrial", units: 1, sensitiveArea: false }).category).toBe("high");
  });
  it("treats places of worship as low and everything else as low or medium", () => {
    expect(screenEia({ use: "worship", units: 1, sensitiveArea: false }).category).toBe("low");
    expect(screenEia({ use: "apartments", units: 100, sensitiveArea: false }).category).toBe(
      "low_or_medium",
    );
  });
  it("always gives a reason", () => {
    for (const use of ["home", "worship", "industrial"] as const)
      expect(screenEia({ use, units: 1, sensitiveArea: false }).reasons.length).toBeGreaterThan(0);
  });
});

describe("helpers", () => {
  it("reads document keys defensively", () => {
    expect(readyDocs(["title", 3, null, "rates"])).toEqual(["title", "rates"]);
    expect(readyDocs(null)).toEqual([]);
    expect(readyDocs({ a: 1 })).toEqual([]);
  });
  it("detects a missing approvals table by name", () => {
    const e = {
      message: "Could not find the table 'public.project_approvals' in the schema cache",
    };
    expect(isMissingTable(e, "project_approvals")).toBe(true);
    expect(isMissingTable(e, "project_tasks")).toBe(false);
  });
});
