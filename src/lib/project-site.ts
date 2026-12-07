/**
 * Saved site diary and maintenance plan for a project. Row-level security
 * decides access: members read, owners and editors write.
 */
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { LogKind, MaintenanceTemplate } from "@/lib/build-manage";
import { isMissingTable } from "@/lib/project-tasks";

// Schema from migration 20261208120000, kept local until the generated types
// include it (AGENTS.md). Types only: client, auth and RLS are unchanged.
export type SiteLog = {
  id: string;
  project_id: string;
  milestone_id: string | null;
  log_date: string;
  kind: LogKind;
  note: string;
  workers: number | null;
  cost_change_kes: number | null;
  closed: boolean;
  closed_on: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type MaintenanceItem = {
  id: string;
  project_id: string;
  item: string;
  interval_months: number;
  last_done_on: string | null;
  provider: string | null;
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
type SiteDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      project_site_logs: T<SiteLog, "project_id" | "note">;
      project_maintenance: T<MaintenanceItem, "project_id" | "item" | "interval_months">;
    };
  };
};
const db = supabase as unknown as SupabaseClient<SiteDatabase>;

export type SiteRecords = { available: boolean; logs: SiteLog[]; maintenance: MaintenanceItem[] };

export async function loadSite(projectId: string): Promise<SiteRecords> {
  const [logs, maint] = await Promise.all([
    db
      .from("project_site_logs")
      .select("*")
      .eq("project_id", projectId)
      .order("log_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(300),
    db
      .from("project_maintenance")
      .select("*")
      .eq("project_id", projectId)
      .order("item", { ascending: true }),
  ]);
  if (
    isMissingTable(logs.error, "project_site_logs") ||
    isMissingTable(maint.error, "project_maintenance")
  ) {
    return { available: false, logs: [], maintenance: [] };
  }
  if (logs.error) throw logs.error;
  if (maint.error) throw maint.error;
  return {
    available: true,
    logs: (logs.data ?? []).map((l) => ({
      ...l,
      cost_change_kes: l.cost_change_kes == null ? null : Number(l.cost_change_kes),
    })),
    maintenance: maint.data ?? [],
  };
}

export async function addSiteLog(input: {
  projectId: string;
  kind: LogKind;
  note: string;
  logDate: string;
  workers: number | null;
  costChange: number | null;
}): Promise<void> {
  const note = input.note.trim();
  if (!note) throw new Error("Write a note for the entry.");
  const { error } = await db.from("project_site_logs").insert({
    project_id: input.projectId,
    kind: input.kind,
    note,
    log_date: input.logDate,
    workers: input.workers,
    cost_change_kes: input.kind === "variation" ? input.costChange : null,
  });
  if (error) throw error;
}

export async function setLogClosed(id: string, closed: boolean): Promise<void> {
  const { error } = await db.from("project_site_logs").update({ closed }).eq("id", id);
  if (error) throw error;
}

export async function deleteSiteLog(id: string): Promise<void> {
  const { error } = await db.from("project_site_logs").delete().eq("id", id);
  if (error) throw error;
}

/** Add the typical plan, skipping items already on the project. */
export async function seedMaintenance(
  projectId: string,
  items: MaintenanceTemplate[],
): Promise<void> {
  const { error } = await db.from("project_maintenance").upsert(
    items.map((i) => ({
      project_id: projectId,
      item: i.item,
      interval_months: i.interval_months,
      notes: i.why,
    })),
    { onConflict: "project_id,item", ignoreDuplicates: true },
  );
  if (error) throw error;
}

export async function addMaintenance(
  projectId: string,
  item: string,
  intervalMonths: number,
): Promise<void> {
  const t = item.trim();
  if (!t) throw new Error("Name the maintenance item.");
  const { error } = await db
    .from("project_maintenance")
    .insert({ project_id: projectId, item: t, interval_months: intervalMonths });
  if (error) throw error;
}

export async function updateMaintenance(
  id: string,
  patch: Partial<Pick<MaintenanceItem, "last_done_on" | "interval_months" | "provider" | "notes">>,
): Promise<void> {
  const { error } = await db.from("project_maintenance").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteMaintenance(id: string): Promise<void> {
  const { error } = await db.from("project_maintenance").delete().eq("id", id);
  if (error) throw error;
}
