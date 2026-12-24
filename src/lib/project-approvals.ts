/**
 * Saved approval rows for a project. Row-level security decides access:
 * members read, owners and editors write.
 */
import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { ApprovalStatus } from "@/lib/approvals";
import { isMissingTable } from "@/lib/project-tasks";

// Schema from migration 20261208100000, kept local until the generated types
// include it (AGENTS.md). Types only: client, auth and RLS are unchanged.
export type ProjectApproval = {
  id: string;
  project_id: string;
  kind: string;
  status: ApprovalStatus;
  authority: string | null;
  reference_no: string | null;
  submitted_on: string | null;
  decided_on: string | null;
  expires_on: string | null;
  documents_ready: NonNullable<Json>;
  screening: Json | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
type ApprovalDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Tables"> & {
    Tables: Database["public"]["Tables"] & {
      project_approvals: {
        Row: ProjectApproval;
        Insert: Partial<ProjectApproval> & Pick<ProjectApproval, "project_id" | "kind">;
        Update: Partial<ProjectApproval>;
        Relationships: [];
      };
    };
  };
};
const db = supabase as unknown as SupabaseClient<ApprovalDatabase>;

export type ApprovalList = { available: boolean; rows: ProjectApproval[] };

export async function listProjectApprovals(projectId: string): Promise<ApprovalList> {
  const { data, error } = await db
    .from("project_approvals")
    .select("*")
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });
  if (isMissingTable(error, "project_approvals")) return { available: false, rows: [] };
  if (error) throw error;
  return { available: true, rows: data ?? [] };
}

export type ApprovalPatch = Partial<
  Pick<
    ProjectApproval,
    | "status"
    | "authority"
    | "reference_no"
    | "submitted_on"
    | "decided_on"
    | "expires_on"
    | "documents_ready"
    | "screening"
    | "notes"
  >
>;

/** Create or update the project's row for one approval kind. */
export async function saveApproval(
  projectId: string,
  kind: string,
  patch: ApprovalPatch,
): Promise<void> {
  const { error } = await db
    .from("project_approvals")
    .upsert({ project_id: projectId, kind, ...patch }, { onConflict: "project_id,kind" });
  if (error) throw error;
}

export async function removeApproval(projectId: string, kind: string): Promise<void> {
  const { error } = await db
    .from("project_approvals")
    .delete()
    .eq("project_id", projectId)
    .eq("kind", kind);
  if (error) throw error;
}

/** The ticked document keys, tolerating anything unexpected in the column. */
export function readyDocs(v: Json | undefined): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}
