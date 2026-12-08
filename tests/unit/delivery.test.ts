import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import type { BoqLine } from "@/lib/cost-intel";
import {
  boqCsv,
  boqTotals,
  compareBid,
  DEFAULT_MILESTONES,
  editLine,
  paymentSchedule,
  tenderScope,
} from "@/lib/delivery";
import { boqLines } from "@/lib/project-delivery";
import { resolveSteps } from "@/lib/journey";

const priced = (code: string, qty: number, price: number, high?: number): BoqLine => ({
  item_code: code,
  quantity: qty,
  name: code,
  unit: "pc",
  price_kes: price,
  price_kes_high: high ?? null,
  price_source: "Supplier list",
});

describe("boqTotals", () => {
  it("adds contingency to the priced total and range", () => {
    const t = boqTotals([priced("a", 10, 100), priced("b", 2, 500, 600)], 10);
    expect(t.subtotal).toBe(2000);
    expect(t.subtotalHigh).toBe(2200);
    expect(t.contingency).toBe(200);
    expect(t.total).toBe(2200);
    expect(t.totalHigh).toBe(2420);
  });

  it("gives no total when too few lines are priced", () => {
    const unpriced: BoqLine = { item_code: "x", quantity: 1, price_kes: null };
    const t = boqTotals([priced("a", 1, 100), unpriced], 10);
    expect(t.total).toBeNull();
    expect(t.contingency).toBeNull();
  });

  it("clamps contingency between 0 and 50%", () => {
    expect(boqTotals([priced("a", 1, 100)], 90).contingencyPct).toBe(50);
    expect(boqTotals([priced("a", 1, 100)], -5).contingencyPct).toBe(0);
    expect(boqTotals([priced("a", 1, 100)], Number.NaN).contingencyPct).toBe(0);
  });
});

describe("editLine", () => {
  const lines = [priced("a", 10, 100, 120), priced("b", 1, 50)];
  it("changes quantity only on the chosen line", () => {
    const out = editLine(lines, 0, { quantity: 12 });
    expect(out[0].quantity).toBe(12);
    expect(out[1]).toBe(lines[1]);
  });
  it("ignores negative or invalid quantities", () => {
    expect(editLine(lines, 0, { quantity: -1 })[0].quantity).toBe(10);
    expect(editLine(lines, 0, { quantity: Number.NaN })[0].quantity).toBe(10);
  });
  it("labels an edited rate as the owner's and drops the old range", () => {
    const out = editLine(lines, 0, { price_kes: 90 })[0];
    expect(out).toMatchObject({
      price_kes: 90,
      price_kes_high: null,
      price_source: "Edited by project owner",
    });
    const cleared = editLine(lines, 0, { price_kes: null })[0];
    expect(cleared.price_kes).toBeNull();
    expect(cleared.price_source).toBeNull();
  });
});

describe("boqCsv", () => {
  it("escapes commas and quotes and marks unpriced lines", () => {
    const csv = boqCsv([
      { ...priced("a", 2, 10), name: 'Cement, 50kg "bag"' },
      { item_code: "z", quantity: 1, price_kes: null },
    ]);
    const rows = csv.split("\r\n");
    expect(rows[0]).toMatch(/^Item,Kind,Quantity/);
    expect(rows[1]).toBe('"Cement, 50kg ""bag""",material,2,pc,10,20,Supplier list');
    expect(rows[2]).toContain("unpriced");
  });
});

describe("tenderScope", () => {
  it("describes the spec without inventing figures", () => {
    const s = tenderScope({
      typology: "3br",
      structure: "masonry_block",
      finish: "standard",
      county: "Machakos",
      lineCount: 42,
    });
    expect(s).toContain("3BR");
    expect(s).toContain("masonry block");
    expect(s).toContain("Machakos");
    expect(s).toContain("42-line");
    expect(s).not.toMatch(/KES/);
  });
});

describe("compareBid", () => {
  it("flags bids far below the BOQ as well as above its range", () => {
    expect(compareBid(700_000, 1_000_000, 1_200_000)?.tone).toBe("low");
    expect(compareBid(1_100_000, 1_000_000, 1_200_000)?.tone).toBe("in_range");
    expect(compareBid(1_400_000, 1_000_000, 1_200_000)?.tone).toBe("high");
  });
  it("reports the difference in percent", () => {
    expect(compareBid(1_050_000, 1_000_000, null)?.deltaPct).toBe(5);
  });
  it("says nothing without both figures", () => {
    expect(compareBid(null, 1_000_000, null)).toBeNull();
    expect(compareBid(1, null, null)).toBeNull();
  });
});

describe("paymentSchedule", () => {
  it("splits the sum by stage, holds retention and settles rounding on the last stage", () => {
    const s = paymentSchedule(3_333_333, DEFAULT_MILESTONES, 10);
    expect(s.balanced).toBe(true);
    expect(s.grossTotal).toBe(3_333_333);
    expect(s.rows[0].gross).toBe(333_333);
    expect(s.rows[0].retention).toBe(33_333);
    expect(s.netTotal + s.retentionTotal).toBe(s.grossTotal);
  });
  it("reports unbalanced stage shares", () => {
    const s = paymentSchedule(1_000_000, [{ title: "a", share_pct: 60 }], 5);
    expect(s.balanced).toBe(false);
    expect(s.sharesTotal).toBe(60);
  });
  it("default stages add to 100%", () => {
    expect(DEFAULT_MILESTONES.reduce((a, m) => a + m.share_pct, 0)).toBe(100);
  });
  it("caps retention at 20%", () => {
    expect(paymentSchedule(100, [{ title: "a", share_pct: 100 }], 50).rows[0].retention).toBe(20);
  });
});

describe("saved BOQ lines", () => {
  it("keeps only well-formed lines", () => {
    expect(boqLines([{ item_code: "a", quantity: 1 }, { item_code: 3 }, null, "x"]).length).toBe(1);
    expect(boqLines(null)).toEqual([]);
  });
});

describe("journey signals from delivery", () => {
  it("ticks the estimate, contractor and contract steps", () => {
    const base = { hasPlace: false, savedReports: 0, listings: 0, financing: 0, bids: 0 };
    const st = resolveSteps(new Map(), { ...base, boq: 1, contracts: 1, contractsSigned: 0 });
    expect(st.get("costing_estimate")?.status).toBe("done");
    expect(st.get("tender_select")?.status).toBe("done");
    expect(st.get("tender_contract")?.status).toBe("todo");
  });
});
