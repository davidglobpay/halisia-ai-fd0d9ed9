import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, FileCheck2, Lock, ShieldCheck } from "lucide-react";
import {
  APPROVAL_KINDS,
  APPROVAL_STATUSES,
  BUILDING_USES,
  blockedBy,
  screenEia,
  SCREENING_NOTE,
  type ApprovalKind,
  type ApprovalStatus,
  type BuildingUse,
  type ScreeningInput,
} from "@/lib/approvals";
import {
  listProjectApprovals,
  readyDocs,
  saveApproval,
  type ApprovalPatch,
  type ProjectApproval,
} from "@/lib/project-approvals";

const TONE: Record<ApprovalStatus, string> = {
  not_started: "text-muted-foreground",
  preparing: "text-sky-300",
  submitted: "text-amber-300",
  queried: "text-orange-300",
  approved: "text-emerald-300",
  rejected: "text-red-300",
  not_required: "text-muted-foreground",
};

export function ApprovalsTracker({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const q = useQuery({
    queryKey: ["project-approvals", projectId],
    queryFn: () => listProjectApprovals(projectId),
  });
  const rows = q.data?.rows ?? [];
  const available = q.data?.available ?? false;
  const approvedCount = rows.filter((r) => r.status === "approved").length;

  return (
    <section
      className="glass mt-4 rounded-2xl border border-white/10 p-4"
      aria-labelledby="approvals-title"
      data-testid="approvals-tracker"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="approvals-title" className="flex items-center gap-1.5 text-sm font-semibold">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Approvals & EIA
        </h2>
        <span className="text-xs text-muted-foreground">
          {approvedCount} approved · {rows.length} tracked
        </span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Track each permit, its documents and dates. HALISIA records what you enter; it does not file
        applications with any authority.
      </p>
      {q.isSuccess && !available && (
        <p className="mt-2 text-xs text-amber-200" role="note">
          Saving approvals switches on once the latest database update is applied.
        </p>
      )}
      <div className="mt-3 space-y-2">
        {APPROVAL_KINDS.map((kind) => (
          <ApprovalCard
            key={kind.key}
            projectId={projectId}
            kind={kind}
            row={rows.find((r) => r.kind === kind.key)}
            rows={rows}
            editable={canEdit && available}
          />
        ))}
      </div>
    </section>
  );
}

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(`${iso}T00:00:00`).getTime() - Date.now();
  return Number.isFinite(ms) ? Math.ceil(ms / 86_400_000) : null;
}

function ApprovalCard({
  projectId,
  kind,
  row,
  rows,
  editable,
}: {
  projectId: string;
  kind: ApprovalKind;
  row: ProjectApproval | undefined;
  rows: ProjectApproval[];
  editable: boolean;
}) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ApprovalPatch>({});
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft({
      status: row?.status ?? "not_started",
      reference_no: row?.reference_no ?? null,
      submitted_on: row?.submitted_on ?? null,
      decided_on: row?.decided_on ?? null,
      expires_on: row?.expires_on ?? null,
      documents_ready: readyDocs(row?.documents_ready),
      notes: row?.notes ?? null,
    });
  }, [row]);

  const save = useMutation({
    mutationFn: (patch: ApprovalPatch) =>
      saveApproval(projectId, kind.key, { authority: kind.authority, ...patch }),
    onSuccess: () => {
      setMsg("Saved.");
      void qc.invalidateQueries({ queryKey: ["project-approvals", projectId] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not save."),
  });

  const status = (row?.status ?? "not_started") as ApprovalStatus;
  const ticked = readyDocs(draft.documents_ready);
  const blockers = blockedBy(kind, rows);
  const expiry = daysUntil(row?.expires_on ?? null);
  const set = (p: ApprovalPatch) => setDraft((d) => ({ ...d, ...p }));
  const field =
    "w-full min-h-9 rounded-lg border border-white/15 bg-background/70 px-2 text-xs disabled:opacity-60";

  return (
    <div className="rounded-xl border border-white/10" data-testid={`approval-${kind.key}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
      >
        <span className="min-w-0">
          <span className="block text-sm font-medium">
            {kind.title}
            {kind.optional && (
              <span className="ml-1.5 rounded-full border border-white/15 px-1.5 text-[10px] font-normal text-muted-foreground">
                if applicable
              </span>
            )}
          </span>
          <span className="block text-xs text-muted-foreground">{kind.authority}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {expiry != null && expiry <= 60 && status === "approved" && (
            <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              {expiry < 0 ? "expired" : `expires in ${expiry}d`}
            </span>
          )}
          <span className={`text-xs ${TONE[status]}`}>
            {APPROVAL_STATUSES.find((s) => s.value === status)?.label}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </span>
      </button>

      {open && (
        <div className="border-t border-white/10 px-3 py-3 text-sm">
          <p className="text-xs text-muted-foreground">{kind.what}</p>
          {blockers.length > 0 && status === "not_started" && (
            <p className="mt-2 flex items-center gap-1 text-xs text-amber-200">
              <Lock className="h-3 w-3" aria-hidden="true" /> Usually follows:{" "}
              {blockers.map((b) => b.title).join(", ")}
            </p>
          )}

          {kind.key === "eia" && (
            <EiaScreening
              initial={row?.screening}
              editable={editable}
              onSave={(screening) => save.mutate({ ...draft, screening })}
            />
          )}

          <fieldset className="mt-3" disabled={!editable}>
            <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Documents ({ticked.length}/{kind.docs.length} ready)
            </legend>
            <ul className="mt-1 space-y-1">
              {kind.docs.map((d) => (
                <li key={d.key}>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={ticked.includes(d.key)}
                      onChange={(e) =>
                        set({
                          documents_ready: e.target.checked
                            ? [...ticked, d.key]
                            : ticked.filter((k) => k !== d.key),
                        })
                      }
                    />
                    {d.label}
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>

          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <label className="text-xs">
              Status
              <select
                className={field}
                disabled={!editable}
                value={draft.status ?? "not_started"}
                onChange={(e) => set({ status: e.target.value as ApprovalStatus })}
              >
                {APPROVAL_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              Reference number
              <input
                className={field}
                disabled={!editable}
                maxLength={80}
                value={draft.reference_no ?? ""}
                onChange={(e) => set({ reference_no: e.target.value || null })}
              />
            </label>
            <label className="text-xs">
              Submitted on
              <input
                type="date"
                className={field}
                disabled={!editable}
                value={draft.submitted_on ?? ""}
                onChange={(e) => set({ submitted_on: e.target.value || null })}
              />
            </label>
            <label className="text-xs">
              Decided on
              <input
                type="date"
                className={field}
                disabled={!editable}
                value={draft.decided_on ?? ""}
                onChange={(e) => set({ decided_on: e.target.value || null })}
              />
            </label>
            <label className="text-xs">
              Expires on
              <input
                type="date"
                className={field}
                disabled={!editable}
                value={draft.expires_on ?? ""}
                onChange={(e) => set({ expires_on: e.target.value || null })}
              />
            </label>
            <label className="text-xs sm:col-span-2">
              Notes
              <textarea
                className={`${field} py-1.5`}
                rows={2}
                maxLength={2000}
                disabled={!editable}
                value={draft.notes ?? ""}
                onChange={(e) => set({ notes: e.target.value || null })}
              />
            </label>
          </div>
          {editable && (
            <div className="mt-3 flex items-center gap-3">
              <button
                type="button"
                onClick={() => save.mutate(draft)}
                disabled={save.isPending}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-60"
              >
                <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" /> Save
              </button>
              {msg && (
                <span role="status" className="text-xs text-muted-foreground">
                  {msg}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EiaScreening({
  initial,
  editable,
  onSave,
}: {
  initial: unknown;
  editable: boolean;
  onSave: (screening: ScreeningInput & { category: string }) => void;
}) {
  const start = (initial ?? {}) as Partial<ScreeningInput>;
  const [input, setInput] = useState<ScreeningInput>({
    use: start.use ?? "home",
    units: typeof start.units === "number" ? start.units : 1,
    sensitiveArea: start.sensitiveArea === true,
  });
  const result = screenEia(input);
  const field = "w-full min-h-9 rounded-lg border border-white/15 bg-background/70 px-2 text-xs";

  return (
    <div
      className="mt-3 rounded-lg border border-white/10 bg-white/[0.02] p-3"
      data-testid="eia-screening"
    >
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        Quick screening
      </h4>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <label className="text-xs">
          Building use
          <select
            className={field}
            value={input.use}
            onChange={(e) => setInput((i) => ({ ...i, use: e.target.value as BuildingUse }))}
          >
            {BUILDING_USES.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Units
          <input
            type="number"
            min={1}
            max={100000}
            className={field}
            value={input.units}
            onChange={(e) =>
              setInput((i) => ({
                ...i,
                units: Math.max(1, Math.round(Number(e.target.value) || 1)),
              }))
            }
          />
        </label>
        <label className="flex items-end gap-2 pb-2 text-xs">
          <input
            type="checkbox"
            checked={input.sensitiveArea}
            onChange={(e) => setInput((i) => ({ ...i, sensitiveArea: e.target.checked }))}
          />
          Wetland, river, forest, coast or protected area on or beside the site
        </label>
      </div>
      <p className="mt-2 text-sm" data-testid="eia-result">
        <span className="font-medium">
          {result.category === "high"
            ? "Likely high risk."
            : result.category === "low"
              ? "Likely low risk."
              : "Likely low or medium risk."}
        </span>{" "}
        {result.report}
      </p>
      <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground">
        {result.reasons.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-muted-foreground">{SCREENING_NOTE}</p>
      {editable && (
        <button
          type="button"
          onClick={() => onSave({ ...input, category: result.category })}
          className="mt-2 min-h-8 rounded-lg border border-white/15 px-3 text-xs"
        >
          Save screening to this project
        </button>
      )}
    </div>
  );
}
