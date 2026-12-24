/**
 * Saved BOQ, contracts and milestones for a project. Row-level security
 * decides access: members read, owners and editors write.
 */
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { BoqLine } from "@/lib/cost-intel";
import { isMissingTable } from "@/lib/project-tasks";

// Schema from migration 20261208110000, kept local until the generated types
// include it (AGENTS.md). Types only: client, auth and RLS are unchanged.
export type ProjectBoq = {
  id: string;
  project_id: string;
  typology: string;
  structure: string;
  finish: string;
  county: string | null;
  lines: Json;
  contingency_pct: number;
  total_kes: number | null;
  total_high_kes: number | null;
  priced_share: number | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type ContractStatus = "draft" | "signed" | "active" | "completed" | "terminated";
export type ProjectContract = {
  id: string;
  project_id: string;
  bid_request_id: string | null;
  bid_proposal_id: string | null;
  contractor_name: string;
  contractor_nca_no: string | null;
  scope: string | null;
  contract_sum_kes: number;
  retention_pct: number;
  status: ContractStatus;
  signed_on: string | null;
  start_on: string | null;
  completion_on: string | null;
  defects_end_on: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type MilestoneStatus = "planned" | "in_progress" | "completed" | "certified" | "paid";
export type ProjectMilestone = {
  id: string;
  project_id: string;
  contract_id: string | null;
  seq: number;
  title: string;
  share_pct: number | null;
  amount_kes: number | null;
  status: MilestoneStatus;
  progress_pct: number;
  due_on: string | null;
  certified_on: string | null;
  paid_on: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

type T<Row, Req extends keyof Row> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Req>;
  Update: Partial<Row>;
  Relationships: [];
};
type DeliveryDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      project_boqs: T<ProjectBoq, "project_id" | "typology" | "structure" | "finish">;
      project_contracts: T<ProjectContract, "project_id" | "contractor_name" | "contract_sum_kes">;
      project_milestones: T<ProjectMilestone, "project_id" | "title">;
    };
  };
};
const db = supabase as unknown as SupabaseClient<DeliveryDatabase>;

export const CONTRACT_STATUSES: Array<{ value: ContractStatus; label: string }> = [
  { value: "draft", label: "Draft" },
  { value: "signed", label: "Signed" },
  { value: "active", label: "Works under way" },
  { value: "completed", label: "Completed" },
  { value: "terminated", label: "Terminated" },
];

export const MILESTONE_STATUSES: Array<{ value: MilestoneStatus; label: string }> = [
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Work completed" },
  { value: "certified", label: "Certified" },
  { value: "paid", label: "Paid" },
];

export type Delivery = {
  available: boolean;
  boq: ProjectBoq | null;
  contracts: ProjectContract[];
  milestones: ProjectMilestone[];
};

export async function loadDelivery(projectId: string): Promise<Delivery> {
  const [boq, contracts, milestones] = await Promise.all([
    db.from("project_boqs").select("*").eq("project_id", projectId).maybeSingle(),
    db
      .from("project_contracts")
      .select("*")
      .eq("project_id", projectId)
      .order("created_at", { ascending: true }),
    db
      .from("project_milestones")
      .select("*")
      .eq("project_id", projectId)
      .order("seq", { ascending: true }),
  ]);
  if (
    isMissingTable(boq.error, "project_boqs") ||
    isMissingTable(contracts.error, "project_contracts") ||
    isMissingTable(milestones.error, "project_milestones")
  ) {
    return { available: false, boq: null, contracts: [], milestones: [] };
  }
  for (const r of [boq, contracts, milestones]) if (r.error) throw r.error;
  return {
    available: true,
    boq: boq.data ?? null,
    contracts: (contracts.data ?? []).map((c) => ({
      ...c,
      contract_sum_kes: Number(c.contract_sum_kes),
      retention_pct: Number(c.retention_pct),
    })),
    milestones: (milestones.data ?? []).map((m) => ({
      ...m,
      share_pct: m.share_pct == null ? null : Number(m.share_pct),
      amount_kes: m.amount_kes == null ? null : Number(m.amount_kes),
    })),
  };
}

/** The saved lines, tolerating anything unexpected in the column. */
export function boqLines(v: Json | undefined): BoqLine[] {
  if (!Array.isArray(v)) return [];
  const ok = v.filter((x) => {
    if (x == null || typeof x !== "object" || Array.isArray(x)) return false;
    const o = x as Record<string, unknown>;
    return typeof o.item_code === "string" && typeof o.quantity === "number";
  });
  return ok as unknown as BoqLine[];
}

export async function saveBoq(input: {
  projectId: string;
  typology: string;
  structure: string;
  finish: string;
  county: string | null;
  lines: BoqLine[];
  contingencyPct: number;
  total: number | null;
  totalHigh: number | null;
  pricedShare: number;
}): Promise<void> {
  const { error } = await db.from("project_boqs").upsert(
    {
      project_id: input.projectId,
      typology: input.typology,
      structure: input.structure,
      finish: input.finish,
      county: input.county,
      lines: input.lines as unknown as Json[],
      contingency_pct: input.contingencyPct,
      total_kes: input.total,
      total_high_kes: input.totalHigh,
      priced_share: Math.round(input.pricedShare * 10000) / 10000,
    },
    { onConflict: "project_id" },
  );
  if (error) throw error;
}

export async function createContract(
  contract: Omit<
    ProjectContract,
    "id" | "created_by" | "created_at" | "updated_at" | "defects_end_on" | "notes" | "status"
  > & { status?: ContractStatus },
  milestones: Array<{ title: string; share_pct: number; amount_kes: number }>,
): Promise<string> {
  const { data, error } = await db
    .from("project_contracts")
    .insert({ ...contract, contractor_name: contract.contractor_name.trim() })
    .select("id")
    .single();
  if (error) throw error;
  if (milestones.length) {
    const { error: mErr } = await db.from("project_milestones").insert(
      milestones.map((m, i) => ({
        project_id: contract.project_id,
        contract_id: data.id,
        seq: i,
        title: m.title.trim(),
        share_pct: m.share_pct,
        amount_kes: m.amount_kes,
      })),
    );
    if (mErr) throw mErr;
  }
  return data.id;
}

export async function updateContract(
  id: string,
  patch: Partial<
    Pick<
      ProjectContract,
      "status" | "signed_on" | "start_on" | "completion_on" | "defects_end_on" | "notes"
    >
  >,
): Promise<void> {
  const { error } = await db.from("project_contracts").update(patch).eq("id", id);
  if (error) throw error;
}

export async function updateMilestone(
  id: string,
  patch: Partial<
    Pick<
      ProjectMilestone,
      "status" | "progress_pct" | "due_on" | "certified_on" | "paid_on" | "notes"
    >
  >,
): Promise<void> {
  const { error } = await db.from("project_milestones").update(patch).eq("id", id);
  if (error) throw error;
}
