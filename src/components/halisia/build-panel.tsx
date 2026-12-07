import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, HardHat, KeyRound, Plus, Trash2 } from "lucide-react";
import {
  buildProgress,
  HANDOVER_PACK,
  handoverTaskKey,
  LOG_KINDS,
  snags,
  variations,
  type LogKind,
} from "@/lib/build-manage";
import {
  loadDelivery,
  MILESTONE_STATUSES,
  updateMilestone,
  type MilestoneStatus,
  type ProjectMilestone,
} from "@/lib/project-delivery";
import { addSiteLog, deleteSiteLog, loadSite, setLogClosed } from "@/lib/project-site";
import { clearStepStatus, listProjectTasks, setStepStatus } from "@/lib/project-tasks";

const kes = (n: number | null | undefined) =>
  n == null ? "—" : `KES ${Math.round(n).toLocaleString("en-KE")}`;
const field =
  "w-full min-h-9 rounded-lg border border-white/15 bg-background/70 px-2 text-xs disabled:opacity-60";
const today = () => new Date().toISOString().slice(0, 10);

export function BuildPanel({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const deliveryQ = useQuery({
    queryKey: ["project-delivery", projectId],
    queryFn: () => loadDelivery(projectId),
  });
  const siteQ = useQuery({
    queryKey: ["project-site", projectId],
    queryFn: () => loadSite(projectId),
  });
  const tasksQ = useQuery({
    queryKey: ["project-tasks", projectId],
    queryFn: () => listProjectTasks(projectId),
  });
  const [msg, setMsg] = useState<string | null>(null);
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : "Could not save.");

  const delivery = deliveryQ.data;
  const site = siteQ.data;
  const available = (delivery?.available ?? false) && (site?.available ?? false);
  const editable = canEdit && available;
  const contract =
    delivery?.contracts.find((c) => c.status !== "terminated") ?? delivery?.contracts[0] ?? null;
  const milestones = (delivery?.milestones ?? []).filter(
    (m) => !contract || m.contract_id === contract.id,
  );
  const progress = buildProgress(milestones, contract?.retention_pct ?? 0);
  const logs = site?.logs ?? [];
  const vars = variations(logs);
  const snagCount = snags(logs);
  const packDone = new Set(
    (tasksQ.data?.rows ?? [])
      .filter((r) => r.step_key?.startsWith("handover_doc_") && r.status === "done")
      .map((r) => r.step_key),
  );

  const refreshDelivery = () => qc.invalidateQueries({ queryKey: ["project-delivery", projectId] });
  const refreshSite = () => qc.invalidateQueries({ queryKey: ["project-site", projectId] });

  const stage = useMutation({
    mutationFn: ({
      m,
      patch,
    }: {
      m: ProjectMilestone;
      patch: Parameters<typeof updateMilestone>[1];
    }) => updateMilestone(m.id, patch),
    onSuccess: () => void refreshDelivery(),
    onError: fail,
  });
  const close = useMutation({
    mutationFn: ({ id, closed }: { id: string; closed: boolean }) => setLogClosed(id, closed),
    onSuccess: () => void refreshSite(),
    onError: fail,
  });
  const removeLog = useMutation({
    mutationFn: (id: string) => deleteSiteLog(id),
    onSuccess: () => void refreshSite(),
    onError: fail,
  });
  const pack = useMutation({
    mutationFn: ({ key, on }: { key: string; on: boolean }) =>
      on
        ? setStepStatus(projectId, handoverTaskKey(key), "done")
        : clearStepStatus(projectId, handoverTaskKey(key)),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["project-tasks", projectId] }),
    onError: fail,
  });

  const setStage = (m: ProjectMilestone, status: MilestoneStatus) =>
    stage.mutate({
      m,
      patch: {
        status,
        ...(status === "completed" || status === "certified" || status === "paid"
          ? { progress_pct: 100 }
          : {}),
        ...(status === "certified" && !m.certified_on ? { certified_on: today() } : {}),
        ...(status === "paid" && !m.paid_on ? { paid_on: today() } : {}),
      },
    });

  return (
    <section
      className="glass mt-4 rounded-2xl border border-white/10 p-4"
      aria-labelledby="build-title"
      data-testid="build-panel"
    >
      <h2 id="build-title" className="flex items-center gap-1.5 text-sm font-semibold">
        <HardHat className="h-4 w-4" aria-hidden="true" /> Build & handover
      </h2>
      {(deliveryQ.isSuccess && !delivery?.available) || (siteQ.isSuccess && !site?.available) ? (
        <p className="mt-2 text-xs text-amber-200" role="note">
          Saving switches on once the latest database updates are applied.
        </p>
      ) : null}

      {/* ---------------------------------------------------- stages */}
      <div className="mt-3" data-testid="build-stages">
        {!contract ? (
          <p className="text-sm text-muted-foreground">
            Record a building contract above to track its stages and payments here.
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
              <span>
                <span className="font-medium">{contract.contractor_name}</span> ·{" "}
                {progress.stagesDone}/{progress.stages} stages done
              </span>
              <span className="text-xs text-muted-foreground">
                Contract {kes(contract.contract_sum_kes)}
                {vars.approved !== 0
                  ? ` · with approved variations ${kes(contract.contract_sum_kes + vars.approved)}`
                  : ""}
              </span>
            </div>
            <div
              className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-label="Construction progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress.progressPct}
            >
              <div
                className="h-full bg-emerald-400"
                style={{ width: `${progress.progressPct}%` }}
              />
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-1 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Progress</dt>
                <dd>{progress.progressPct}%</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Paid (net)</dt>
                <dd>{kes(progress.paid)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Certified, unpaid</dt>
                <dd>{kes(progress.certifiedUnpaid)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Retention held</dt>
                <dd>{kes(progress.retentionHeld)}</dd>
              </div>
            </dl>
            <ul className="mt-3 divide-y divide-white/5">
              {milestones.map((m) => (
                <li key={m.id} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center">
                  <span className="min-w-0 flex-1 text-sm">
                    {m.title}
                    <span className="block text-[11px] text-muted-foreground">
                      {m.share_pct != null ? `${m.share_pct}% · ` : ""}
                      {kes(m.amount_kes)}
                      {m.certified_on ? ` · certified ${m.certified_on}` : ""}
                      {m.paid_on ? ` · paid ${m.paid_on}` : ""}
                    </span>
                  </span>
                  <label>
                    <span className="sr-only">Progress of {m.title}</span>
                    <select
                      className={`${field} w-20`}
                      value={String(Math.round(m.progress_pct / 10) * 10)}
                      disabled={!editable || m.status === "paid" || m.status === "certified"}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        stage.mutate({
                          m,
                          patch: {
                            progress_pct: v,
                            ...(m.status === "planned" && v > 0
                              ? { status: "in_progress" as const }
                              : {}),
                          },
                        });
                      }}
                    >
                      {Array.from({ length: 11 }, (_, i) => i * 10).map((v) => (
                        <option key={v} value={v}>
                          {v}%
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="sr-only">Status of {m.title}</span>
                    <select
                      className={`${field} w-36`}
                      value={m.status}
                      disabled={!editable}
                      onChange={(e) => setStage(m, e.target.value as MilestoneStatus)}
                    >
                      {MILESTONE_STATUSES.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </li>
              ))}
            </ul>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Pay a stage only after your supervising engineer or quantity surveyor certifies it.
            </p>
          </>
        )}
      </div>

      {/* ------------------------------------------------- site diary */}
      <SiteDiary
        projectId={projectId}
        editable={editable}
        onError={fail}
        onSaved={() => void refreshSite()}
      />
      <div className="mt-3 space-y-1" data-testid="site-log">
        {logs.length === 0 ? (
          <p className="text-sm text-muted-foreground">No diary entries yet.</p>
        ) : (
          logs.slice(0, 30).map((l) => (
            <div key={l.id} className="flex items-start justify-between gap-2 text-sm">
              <span
                className={
                  l.closed && l.kind !== "variation" ? "text-muted-foreground line-through" : ""
                }
              >
                <span className="text-xs text-muted-foreground">
                  {l.log_date} · {LOG_KINDS.find((k) => k.value === l.kind)?.label ?? l.kind}
                  {l.workers != null ? ` · ${l.workers} on site` : ""}
                  {l.kind === "variation"
                    ? ` · ${l.cost_change_kes != null && l.cost_change_kes > 0 ? "+" : ""}${kes(l.cost_change_kes)} · ${l.closed ? "approved" : "pending"}`
                    : ""}
                </span>
                <span className="block">{l.note}</span>
              </span>
              {editable && (
                <span className="flex shrink-0 items-center gap-2">
                  {(l.kind === "variation" || l.kind === "snag" || l.kind === "issue") && (
                    <button
                      type="button"
                      onClick={() => close.mutate({ id: l.id, closed: !l.closed })}
                      className="rounded border border-white/15 px-2 py-0.5 text-[11px]"
                    >
                      {l.closed ? "Reopen" : l.kind === "variation" ? "Approve" : "Resolved"}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeLog.mutate(l.id)}
                    aria-label="Delete diary entry"
                    className="text-muted-foreground hover:text-red-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </span>
              )}
            </div>
          ))
        )}
        {(vars.count > 0 || snagCount.open + snagCount.closed > 0) && (
          <p className="pt-1 text-xs text-muted-foreground">
            Variations: {kes(vars.approved)} approved, {kes(vars.pending)} pending · Snags:{" "}
            {snagCount.open} open, {snagCount.closed} fixed
          </p>
        )}
      </div>

      {/* ------------------------------------------------ handover pack */}
      <div className="mt-5" data-testid="handover-pack">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> Handover pack ({packDone.size}/
          {HANDOVER_PACK.length})
        </h3>
        <ul className="mt-1 grid gap-1 sm:grid-cols-2">
          {HANDOVER_PACK.map((d) => (
            <li key={d.key}>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  disabled={!(canEdit && (tasksQ.data?.available ?? false)) || pack.isPending}
                  checked={packDone.has(handoverTaskKey(d.key))}
                  onChange={(e) => pack.mutate({ key: d.key, on: e.target.checked })}
                />
                {d.label}
              </label>
            </li>
          ))}
        </ul>
      </div>
      {msg && (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {msg}
        </p>
      )}
    </section>
  );
}

function SiteDiary({
  projectId,
  editable,
  onError,
  onSaved,
}: {
  projectId: string;
  editable: boolean;
  onError: (e: unknown) => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<LogKind>("progress");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today());
  const [workers, setWorkers] = useState("");
  const [cost, setCost] = useState("");
  const add = useMutation({
    mutationFn: () =>
      addSiteLog({
        projectId,
        kind,
        note,
        logDate: date,
        workers: workers === "" ? null : Math.max(0, Math.round(Number(workers))),
        costChange: cost === "" ? null : Number(cost),
      }),
    onSuccess: () => {
      setNote("");
      setCost("");
      onSaved();
    },
    onError,
  });
  if (!editable)
    return (
      <h3 className="mt-5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" /> Site diary
      </h3>
    );
  return (
    <form
      className="mt-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (note.trim()) add.mutate();
      }}
    >
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" /> Site diary
      </h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-4">
        <label className="text-xs">
          Date
          <input
            type="date"
            className={field}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="text-xs">
          Type
          <select
            className={field}
            value={kind}
            onChange={(e) => setKind(e.target.value as LogKind)}
          >
            {LOG_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Workers on site
          <input
            type="number"
            min={0}
            className={field}
            value={workers}
            onChange={(e) => setWorkers(e.target.value)}
          />
        </label>
        {kind === "variation" ? (
          <label className="text-xs">
            Cost change (KES, minus for savings)
            <input
              type="number"
              className={field}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
          </label>
        ) : (
          <span />
        )}
        <label className="text-xs sm:col-span-3">
          Note
          <input
            className={field}
            maxLength={2000}
            value={note}
            placeholder="e.g. Foundation concrete poured; engineer inspected reinforcement"
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={!note.trim() || add.isPending}
            className="inline-flex min-h-9 w-full items-center justify-center gap-1 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add entry
          </button>
        </div>
      </div>
    </form>
  );
}
