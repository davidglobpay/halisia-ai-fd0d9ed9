/**
 * Saved journey task rows for a project. Row-level security decides access:
 * members read, owners and editors write.
 */
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { TaskStatus } from "@/lib/journey";

// Schema from migration 20261208090000, kept local until the generated types
// include it (AGENTS.md). Types only: client, auth and RLS are unchanged.
export type ProjectTask = {
  id: string;
  project_id: string;
  step_key: string | null;
  title: string | null;
  status: TaskStatus;
  due_on: string | null;
  owner_note: string | null;
  notes: string | null;
  completed_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
type TaskDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      project_tasks: {
        Row: ProjectTask;
        Insert: Partial<ProjectTask> & Pick<ProjectTask, "project_id">;
        Update: Partial<ProjectTask>;
        Relationships: [];
      };
    };
  };
};
const db = supabase as unknown as SupabaseClient<TaskDatabase>;

export type TaskList = {
  /** False until the journey migration has been applied to the database. */
  available: boolean;
  rows: ProjectTask[];
};

/** Postgres "undefined table" or PostgREST "not in schema cache". */
export function isMissingTable(
  error: { code?: string; message?: string } | null,
  table = "project_tasks",
): boolean {
  if (!error) return false;
  const msg = error.message ?? "";
  return (
    error.code === "42P01" ||
    error.code === "PGRST205" ||
    (msg.includes(table) && /does not exist|schema cache/.test(msg))
  );
}

export async function listProjectTasks(projectId: string): Promise<TaskList> {
  const { data, error } = await db
    .from("project_tasks")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });
  if (isMissingTable(error)) return { available: false, rows: [] };
  if (error) throw error;
  return { available: true, rows: data ?? [] };
}

/** Saved status for each template step. */
export function savedStepStatuses(rows: ProjectTask[]): Map<string, TaskStatus> {
  const out = new Map<string, TaskStatus>();
  for (const r of rows) if (r.step_key) out.set(r.step_key, r.status);
  return out;
}

export async function setStepStatus(
  projectId: string,
  stepKey: string,
  status: TaskStatus,
): Promise<void> {
  const { error } = await db
    .from("project_tasks")
    .upsert(
      { project_id: projectId, step_key: stepKey, status },
      { onConflict: "project_id,step_key" },
    );
  if (error) throw error;
}

/** Forget the saved choice so the step goes back to its detected or default state. */
export async function clearStepStatus(projectId: string, stepKey: string): Promise<void> {
  const { error } = await db
    .from("project_tasks")
    .delete()
    .eq("project_id", projectId)
    .eq("step_key", stepKey);
  if (error) throw error;
}

export async function addCustomTask(projectId: string, title: string): Promise<void> {
  const t = title.trim();
  if (!t || t.length > 200) throw new Error("Give the task a title of up to 200 characters.");
  const { error } = await db.from("project_tasks").insert({ project_id: projectId, title: t });
  if (error) throw error;
}

export async function updateCustomTask(
  id: string,
  patch: Partial<Pick<ProjectTask, "status" | "due_on" | "notes">>,
): Promise<void> {
  const { error } = await db.from("project_tasks").update(patch).eq("id", id);
  if (error) throw error;
}

export async function deleteCustomTask(id: string): Promise<void> {
  const { error } = await db.from("project_tasks").delete().eq("id", id);
  if (error) throw error;
}
