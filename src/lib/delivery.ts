/**
 * Project delivery maths: the project's bill of quantities, comparing bids
 * against it, and a building contract's stage payments with retention.
 *
 * Pure functions only. Figures come from the BOQ lines and the numbers the
 * owner enters; nothing here invents a price.
 */
import { costBoq, type BoqCosting, type BoqLine } from "@/lib/cost-intel";

// -------------------------------------------------------------------- BOQ

export type BoqTotals = {
  costing: BoqCosting;
  contingencyPct: number;
  /** Null when too few lines are priced to give an honest total. */
  subtotal: number | null;
  subtotalHigh: number | null;
  contingency: number | null;
  total: number | null;
  totalHigh: number | null;
};

export function clampPct(v: number, max: number): number {
  return Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0;
}

/** Cost the lines and add a contingency on top. */
export function boqTotals(lines: BoqLine[], contingencyPct: number): BoqTotals {
  const costing = costBoq(lines);
  const pct = clampPct(contingencyPct, 50);
  const add = (v: number | null) => (v == null ? null : Math.round(v * (1 + pct / 100)));
  return {
    costing,
    contingencyPct: pct,
    subtotal: costing.total,
    subtotalHigh: costing.totalHigh,
    contingency: costing.total == null ? null : Math.round((costing.total * pct) / 100),
    total: add(costing.total),
    totalHigh: add(costing.totalHigh),
  };
}

/** Change one line's quantity or rate. A rate edit drops the old price range and source. */
export function editLine(
  lines: BoqLine[],
  index: number,
  patch: { quantity?: number; price_kes?: number | null },
): BoqLine[] {
  return lines.map((l, i) => {
    if (i !== index) return l;
    const next = { ...l };
    if (patch.quantity !== undefined && Number.isFinite(patch.quantity) && patch.quantity >= 0) {
      next.quantity = patch.quantity;
    }
    if (patch.price_kes !== undefined) {
      const p = patch.price_kes;
      next.price_kes = p != null && Number.isFinite(p) && p > 0 ? p : null;
      next.price_kes_high = null;
      next.price_source = next.price_kes == null ? null : "Edited by project owner";
      next.price_date = null;
    }
    return next;
  });
}

function csvCell(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV of the BOQ for sharing with a quantity surveyor or bidders. */
export function boqCsv(lines: BoqLine[]): string {
  const costed = costBoq(lines).lines;
  const head = ["Item", "Kind", "Quantity", "Unit", "Rate (KES)", "Amount (KES)", "Price source"];
  const rows = costed.map((l) =>
    [
      l.name ?? l.item_code,
      l.kind ?? "material",
      l.quantity,
      l.unit ?? "",
      l.price_kes ?? "",
      l.lineTotal ?? "",
      l.price_source ?? "unpriced",
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...rows].join("\r\n");
}

/** Plain-text scope for a bid request, from the BOQ specification. */
export function tenderScope(spec: {
  typology: string;
  structure: string;
  finish: string;
  county: string | null;
  lineCount: number;
}): string {
  const where = spec.county ? ` in ${spec.county}` : "";
  return (
    `Construction of a ${spec.typology.toUpperCase()} unit${where}: ${spec.structure.replace(/_/g, " ")} ` +
    `structure, ${spec.finish} finish. Priced against a ${spec.lineCount}-line bill of quantities ` +
    `held by the owner; please quote a lump sum and a programme in days.`
  );
}

// ------------------------------------------------------------------- bids

export type BidCheck = {
  deltaPct: number;
  tone: "low" | "in_range" | "high";
  note: string;
};

/**
 * How a bid sits against the BOQ range. A bid far below the BOQ is flagged
 * as well as one above it, because an unrealistically low price is a common
 * cause of stalled builds and variations later.
 */
export function compareBid(
  amount: number | null,
  boqTotal: number | null,
  boqHigh: number | null,
): BidCheck | null {
  if (amount == null || boqTotal == null || !(amount > 0) || !(boqTotal > 0)) return null;
  const high = boqHigh != null && boqHigh >= boqTotal ? boqHigh : boqTotal;
  const deltaPct = Math.round(((amount - boqTotal) / boqTotal) * 1000) / 10;
  if (amount < boqTotal * 0.8)
    return {
      deltaPct,
      tone: "low",
      note: "More than 20% under the BOQ. Ask how they priced it before accepting.",
    };
  if (amount > high * 1.1)
    return { deltaPct, tone: "high", note: "Above the BOQ range. Ask for an itemised breakdown." };
  return { deltaPct, tone: "in_range", note: "Within the expected range for this BOQ." };
}

// -------------------------------------------------------------- contracts

export type MilestoneDraft = { title: string; share_pct: number };

/**
 * A common starting split for a house build. Owners and contractors agree
 * their own; this only saves typing.
 */
export const DEFAULT_MILESTONES: MilestoneDraft[] = [
  { title: "Mobilisation and site set-up", share_pct: 10 },
  { title: "Substructure and foundations", share_pct: 15 },
  { title: "Walling up to ring beam", share_pct: 20 },
  { title: "Roof structure and covering", share_pct: 20 },
  { title: "Services, plastering and finishes", share_pct: 25 },
  { title: "Practical completion", share_pct: 10 },
];

export type ScheduledPayment = MilestoneDraft & {
  gross: number;
  retention: number;
  net: number;
};

export type PaymentSchedule = {
  rows: ScheduledPayment[];
  sharesTotal: number;
  /** True when the shares add up to 100%. */
  balanced: boolean;
  grossTotal: number;
  retentionTotal: number;
  netTotal: number;
};

/**
 * Stage payments: each stage's share of the contract sum, less retention.
 * Rounding is settled on the last row so the gross total equals the sum.
 */
export function paymentSchedule(
  contractSum: number,
  milestones: MilestoneDraft[],
  retentionPct: number,
): PaymentSchedule {
  const sum = Number.isFinite(contractSum) && contractSum > 0 ? contractSum : 0;
  const ret = clampPct(retentionPct, 20);
  const sharesTotal =
    Math.round(milestones.reduce((s, m) => s + (m.share_pct || 0), 0) * 100) / 100;
  const balanced = Math.abs(sharesTotal - 100) < 0.01;
  let running = 0;
  const rows = milestones.map((m, i) => {
    let gross = Math.round((sum * (m.share_pct || 0)) / 100);
    if (balanced && i === milestones.length - 1) gross = Math.round(sum) - running;
    running += gross;
    const retention = Math.round((gross * ret) / 100);
    return { ...m, gross, retention, net: gross - retention };
  });
  return {
    rows,
    sharesTotal,
    balanced,
    grossTotal: rows.reduce((s, r) => s + r.gross, 0),
    retentionTotal: rows.reduce((s, r) => s + r.retention, 0),
    netTotal: rows.reduce((s, r) => s + r.net, 0),
  };
}
