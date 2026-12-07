/**
 * Construction progress, variations, snags, handover and maintenance.
 *
 * Pure functions only. Every figure is computed from what the owner has
 * recorded: contract stages, site diary entries and maintenance dates.
 */

// ---------------------------------------------------------------- build

export type MilestoneLike = {
  share_pct: number | null;
  amount_kes: number | null;
  status: "planned" | "in_progress" | "completed" | "certified" | "paid";
  progress_pct: number;
};

export type BuildProgress = {
  /** Weighted by each stage's share of the contract, 0-100. */
  progressPct: number;
  stages: number;
  stagesDone: number;
  paid: number;
  certifiedUnpaid: number;
  /** Retention withheld from what has been paid so far. */
  retentionHeld: number;
  allPaid: boolean;
};

const DONE = new Set(["completed", "certified", "paid"]);

export function buildProgress(ms: MilestoneLike[], retentionPct: number): BuildProgress {
  if (ms.length === 0)
    return {
      progressPct: 0,
      stages: 0,
      stagesDone: 0,
      paid: 0,
      certifiedUnpaid: 0,
      retentionHeld: 0,
      allPaid: false,
    };
  const weights = ms.map((m) => (m.share_pct != null && m.share_pct > 0 ? m.share_pct : 0));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const w = totalWeight > 0 ? weights : ms.map(() => 1);
  const wSum = w.reduce((a, b) => a + b, 0);
  const pct = ms.reduce((acc, m, i) => {
    const p = DONE.has(m.status) ? 100 : Math.min(100, Math.max(0, m.progress_pct));
    return acc + (p * w[i]) / wSum;
  }, 0);
  const amount = (m: MilestoneLike) =>
    m.amount_kes != null && m.amount_kes > 0 ? m.amount_kes : 0;
  const paidGross = ms.filter((m) => m.status === "paid").reduce((s, m) => s + amount(m), 0);
  const ret = Math.min(20, Math.max(0, retentionPct || 0));
  const retentionHeld = Math.round((paidGross * ret) / 100);
  return {
    progressPct: Math.round(pct),
    stages: ms.length,
    stagesDone: ms.filter((m) => DONE.has(m.status)).length,
    paid: paidGross - retentionHeld,
    certifiedUnpaid: Math.round(
      ms.filter((m) => m.status === "certified").reduce((s, m) => s + amount(m), 0) *
        (1 - ret / 100),
    ),
    retentionHeld,
    allPaid: ms.every((m) => m.status === "paid"),
  };
}

// ----------------------------------------------------------- site diary

export type LogKind = "progress" | "inspection" | "delivery" | "issue" | "variation" | "snag";

export const LOG_KINDS: Array<{ value: LogKind; label: string }> = [
  { value: "progress", label: "Progress" },
  { value: "inspection", label: "Inspection" },
  { value: "delivery", label: "Materials delivery" },
  { value: "issue", label: "Issue" },
  { value: "variation", label: "Variation (cost change)" },
  { value: "snag", label: "Snag (defect to fix)" },
];

export type LogLike = { kind: LogKind; cost_change_kes: number | null; closed: boolean };

export type Variations = { approved: number; pending: number; count: number };

/** Approved variations change the contract sum; pending ones are shown apart. */
export function variations(logs: LogLike[]): Variations {
  let approved = 0;
  let pending = 0;
  let count = 0;
  for (const l of logs) {
    if (l.kind !== "variation") continue;
    count++;
    const v = l.cost_change_kes ?? 0;
    if (l.closed) approved += v;
    else pending += v;
  }
  return { approved: Math.round(approved), pending: Math.round(pending), count };
}

export function snags(logs: LogLike[]): { open: number; closed: number; cleared: boolean } {
  const s = logs.filter((l) => l.kind === "snag");
  const open = s.filter((l) => !l.closed).length;
  return { open, closed: s.length - open, cleared: s.length > 0 && open === 0 };
}

// --------------------------------------------------------------- handover

export const HANDOVER_PACK: Array<{ key: string; label: string }> = [
  { key: "as_built", label: "As-built drawings" },
  { key: "completion_cert", label: "Practical completion certificate" },
  { key: "occupation_cert", label: "Occupation certificate" },
  { key: "struct_cert", label: "Structural engineer's certificate" },
  { key: "warranties", label: "Warranties and guarantees" },
  { key: "manuals", label: "Equipment manuals (pumps, solar, heaters)" },
  { key: "utilities", label: "Water and electricity account details" },
  { key: "keys", label: "All keys, remotes and access codes" },
];

/** Journey task keys used to store each handover pack item. */
export const handoverTaskKey = (k: string) => `handover_doc_${k}`;

// ------------------------------------------------------------ maintenance

export type MaintenanceTemplate = { item: string; interval_months: number; why: string };

/**
 * Typical intervals for a Kenyan home. A starting plan only: follow the
 * manufacturer's guidance and your service provider where they differ.
 */
export const TYPICAL_MAINTENANCE: MaintenanceTemplate[] = [
  {
    item: "Roof and gutters check and clean",
    interval_months: 6,
    why: "Before each rainy season.",
  },
  { item: "Water tank cleaning", interval_months: 6, why: "Keeps stored water clean." },
  {
    item: "Drains and manholes cleared",
    interval_months: 12,
    why: "Prevents blockages and overflow.",
  },
  {
    item: "Septic tank or soak pit inspection",
    interval_months: 12,
    why: "Empty when the inspection says so.",
  },
  { item: "Water pump service", interval_months: 12, why: "Pumps fail quietly until they stop." },
  { item: "Solar water heater service", interval_months: 12, why: "Scale and leaks cut output." },
  { item: "Termite inspection", interval_months: 12, why: "Early treatment is far cheaper." },
  {
    item: "Fire extinguisher service",
    interval_months: 12,
    why: "Extinguishers need regular checks.",
  },
  {
    item: "Electrical installation inspection",
    interval_months: 60,
    why: "By a licensed electrician.",
  },
  { item: "Exterior repaint", interval_months: 60, why: "Protects walls from weather." },
];

export type DueState = {
  /** ISO date when it is next due; null when never done. */
  dueOn: string | null;
  /** Days until due; negative when overdue; null when never done. */
  daysLeft: number | null;
  state: "never" | "overdue" | "soon" | "ok";
};

function addMonths(iso: string, months: number): Date | null {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  // Clamp to the month's last day (31 Jan + 1 month = 28/29 Feb).
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

export function nextDue(lastDone: string | null, intervalMonths: number, today: Date): DueState {
  if (!lastDone) return { dueOn: null, daysLeft: null, state: "never" };
  const due = addMonths(lastDone, intervalMonths);
  if (!due) return { dueOn: null, daysLeft: null, state: "never" };
  const t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const daysLeft = Math.round((due.getTime() - t) / 86_400_000);
  return {
    dueOn: due.toISOString().slice(0, 10),
    daysLeft,
    state: daysLeft < 0 ? "overdue" : daysLeft <= 30 ? "soon" : "ok",
  };
}
