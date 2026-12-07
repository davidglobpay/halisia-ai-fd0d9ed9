import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, Circle, Plus, RotateCcw, Sparkles, Trash2 } from "lucide-react";
import {
  currentPhase,
  JOURNEY,
  nextSteps,
  overallProgress,
  phaseProgress,
  resolveSteps,
  TASK_STATUSES,
  type ProjectSignals,
  type StepState,
  type TaskStatus,
} from "@/lib/journey";
import {
  addCustomTask,
  clearStepStatus,
  deleteCustomTask,
  listProjectTasks,
  savedStepStatuses,
  setStepStatus,
  updateCustomTask,
} from "@/lib/project-tasks";
import { listProjectApprovals } from "@/lib/project-approvals";
import { loadDelivery } from "@/lib/project-delivery";
import { loadSite } from "@/lib/project-site";
import { HANDOVER_PACK, handoverTaskKey, snags } from "@/lib/build-manage";
import { stepsFromApprovals } from "@/lib/approvals";

const STATUS_TONE: Record<TaskStatus, string> = {
  todo: "text-muted-foreground",
  doing: "text-sky-300",
  waiting: "text-amber-300",
  done: "text-emerald-300",
  skipped: "text-muted-foreground line-through",
};

export function ProjectJourney({
  projectId,
  canEdit,
  signals,
}: {
  projectId: string;
  canEdit: boolean;
  signals: ProjectSignals;
}) {
  const qc = useQueryClient();
  const tasksQ = useQuery({
    queryKey: ["project-tasks", projectId],
    queryFn: () => listProjectTasks(projectId),
  });
  const approvalsQ = useQuery({
    queryKey: ["project-approvals", projectId],
    queryFn: () => listProjectApprovals(projectId),
  });
  const deliveryQ = useQuery({
    queryKey: ["project-delivery", projectId],
    queryFn: () => loadDelivery(projectId),
  });
  const siteQ = useQuery({
    queryKey: ["project-site", projectId],
    queryFn: () => loadSite(projectId),
  });
  const [error, setError] = useState<string | null>(null);
  const [openPhase, setOpenPhase] = useState<string | null>(null);
  const [newTask, setNewTask] = useState("");

  const rows = useMemo(() => tasksQ.data?.rows ?? [], [tasksQ.data]);
  const available = tasksQ.data?.available ?? false;
  const approvalRows = approvalsQ.data?.rows;
  const delivery = deliveryQ.data;
  const site = siteQ.data;
  const allSignals = useMemo<ProjectSignals>(
    () => ({
      ...signals,
      boq: delivery?.boq?.total_kes != null ? 1 : 0,
      contracts: delivery?.contracts.length ?? 0,
      contractsSigned:
        delivery?.contracts.filter((c) => ["signed", "active", "completed"].includes(c.status))
          .length ?? 0,
      stagesPaid:
        delivery &&
        delivery.milestones.length > 0 &&
        delivery.milestones.every((m) => m.status === "paid")
          ? 1
          : 0,
      snagsCleared: site && snags(site.logs).cleared ? 1 : 0,
      handoverPack: HANDOVER_PACK.every((d) =>
        rows.some((r) => r.step_key === handoverTaskKey(d.key) && r.status === "done"),
      )
        ? 1
        : 0,
      maintenancePlan: site?.maintenance.length ?? 0,
    }),
    [signals, delivery, site, rows],
  );
  const states = useMemo(
    () =>
      resolveSteps(savedStepStatuses(rows), allSignals, {
        statuses: stepsFromApprovals(approvalRows ?? []),
        via: "approvals tracker",
      }),
    [rows, allSignals, approvalRows],
  );
  const progress = phaseProgress(states);
  const overall = overallProgress(states);
  const current = currentPhase(states);
  const shownPhase = openPhase ?? current.key;
  const upNext = nextSteps(states);
  const custom = rows.filter((r) => !r.step_key);

  const refresh = () => qc.invalidateQueries({ queryKey: ["project-tasks", projectId] });
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "That change could not be saved.");
  const ok = () => {
    setError(null);
    void refresh();
  };

  const setStatus = useMutation({
    mutationFn: ({ key, status }: { key: string; status: TaskStatus }) =>
      setStepStatus(projectId, key, status),
    onSuccess: ok,
    onError: fail,
  });
  const reset = useMutation({
    mutationFn: (key: string) => clearStepStatus(projectId, key),
    onSuccess: ok,
    onError: fail,
  });
  const add = useMutation({
    mutationFn: () => addCustomTask(projectId, newTask),
    onSuccess: () => {
      setNewTask("");
      ok();
    },
    onError: fail,
  });
  const editCustom = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatus }) =>
      updateCustomTask(id, { status }),
    onSuccess: ok,
    onError: fail,
  });
  const removeCustom = useMutation({
    mutationFn: (id: string) => deleteCustomTask(id),
    onSuccess: ok,
    onError: fail,
  });

  const editable = canEdit && available;
  const phase = JOURNEY.find((p) => p.key === shownPhase) ?? current;

  return (
    <section
      className="glass mt-4 rounded-2xl border border-white/10 p-4"
      aria-labelledby="journey-title"
      data-testid="project-journey"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="journey-title" className="text-sm font-semibold">
          Project journey
        </h2>
        <span className="text-xs text-muted-foreground" data-testid="journey-progress">
          {Math.round(overall * 100)}% of required steps closed · now: {current.title}
        </span>
      </div>
      <div
        className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-label="Journey progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(overall * 100)}
      >
        <div className="h-full bg-primary" style={{ width: `${overall * 100}%` }} />
      </div>

      {tasksQ.isSuccess && !available && (
        <p className="mt-3 text-xs text-amber-200" role="note">
          Saving step progress switches on once the latest database update is applied. Steps below
          are ticked from what is already linked to this project.
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-xs text-red-300">
          {error}
        </p>
      )}

      {upNext.length > 0 && (
        <div className="mt-4 rounded-xl border border-primary/30 bg-primary/5 p-3">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Next up
          </h3>
          <ol className="mt-2 space-y-2" data-testid="journey-next">
            {upNext.map((s) => (
              <li key={s.step.key} className="text-sm">
                <span className="font-medium">{s.step.title}</span>
                <span className="text-muted-foreground"> — {s.step.why}</span>
                {s.step.tool ? (
                  <a
                    href={s.step.tool.href}
                    className="ml-1 inline-flex items-center gap-0.5 text-xs underline underline-offset-2"
                  >
                    {s.step.tool.label} <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </a>
                ) : s.step.who ? (
                  <span className="ml-1 text-xs text-muted-foreground">({s.step.who})</span>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      )}

      <nav aria-label="Journey phases" className="mt-4">
        <ol className="flex flex-wrap gap-1.5">
          {progress.map((p, i) => {
            const active = p.phase.key === phase.key;
            return (
              <li key={p.phase.key}>
                <button
                  type="button"
                  onClick={() => setOpenPhase(p.phase.key)}
                  aria-current={active ? "step" : undefined}
                  className={`inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-xs ${
                    active
                      ? "border-primary bg-primary/15"
                      : p.complete
                        ? "border-emerald-400/40 text-emerald-200"
                        : "border-white/15 text-muted-foreground"
                  }`}
                >
                  {p.complete ? (
                    <Check className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <span aria-hidden="true">{i + 1}</span>
                  )}
                  {p.phase.title}
                  <span className="sr-only">
                    , {p.done} of {p.total} required steps closed
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <div className="mt-4" data-testid="journey-phase">
        <h3 className="text-sm font-semibold">{phase.title}</h3>
        <p className="text-xs text-muted-foreground">{phase.summary}</p>
        <ul className="mt-2 divide-y divide-white/5">
          {phase.steps.map((step) => {
            const st = states.get(step.key)!;
            return (
              <StepRow
                key={step.key}
                state={st}
                saved={rows.some((r) => r.step_key === step.key)}
                editable={editable}
                busy={setStatus.isPending || reset.isPending}
                onStatus={(status) => setStatus.mutate({ key: step.key, status })}
                onReset={() => reset.mutate(step.key)}
              />
            );
          })}
        </ul>
      </div>

      <div className="mt-4">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Your own tasks
        </h3>
        {custom.length === 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">None yet.</p>
        ) : (
          <ul className="mt-1 space-y-1">
            {custom.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span className={STATUS_TONE[t.status]}>{t.title}</span>
                {editable && (
                  <span className="flex items-center gap-2">
                    <StatusSelect
                      value={t.status}
                      label={`Status of ${t.title}`}
                      onChange={(status) => editCustom.mutate({ id: t.id, status })}
                    />
                    <button
                      type="button"
                      onClick={() => removeCustom.mutate(t.id)}
                      aria-label={`Delete task ${t.title}`}
                      className="text-muted-foreground hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {editable && (
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (newTask.trim()) add.mutate();
            }}
          >
            <label className="flex-1">
              <span className="sr-only">New task</span>
              <input
                value={newTask}
                maxLength={200}
                onChange={(e) => setNewTask(e.target.value)}
                placeholder="Add a task, e.g. Ask the chief about the access road"
                className="w-full min-h-10 rounded-xl border border-white/15 bg-background/70 px-3 text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={!newTask.trim() || add.isPending}
              className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-white/15 px-3 text-sm disabled:opacity-50"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> Add
            </button>
          </form>
        )}
      </div>

      <p className="mt-4 text-[11px] text-muted-foreground">
        Steps describe the usual Kenyan process as general guidance, not legal, planning or
        financial advice. The authority or professional named for each step makes the decision.
      </p>
    </section>
  );
}

function StepRow({
  state,
  saved,
  editable,
  busy,
  onStatus,
  onReset,
}: {
  state: StepState;
  saved: boolean;
  editable: boolean;
  busy: boolean;
  onStatus: (s: TaskStatus) => void;
  onReset: () => void;
}) {
  const { step, status, detected, via } = state;
  return (
    <li className="flex flex-col gap-2 py-2.5 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <p className={`flex items-center gap-1.5 text-sm font-medium ${STATUS_TONE[status]}`}>
          {status === "done" ? (
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <Circle className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          {step.title}
          {step.optional && (
            <span className="rounded-full border border-white/15 px-1.5 text-[10px] font-normal text-muted-foreground">
              optional
            </span>
          )}
          {detected && (
            <span className="rounded-full border border-emerald-400/30 px-1.5 text-[10px] font-normal text-emerald-200">
              {via ? `from ${via}` : "detected"}
            </span>
          )}
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {step.why}
          {step.who ? ` · ${step.who}` : ""}
        </p>
        {step.tool && (
          <a
            href={step.tool.href}
            className="mt-1 inline-flex items-center gap-0.5 text-xs underline underline-offset-2"
          >
            {step.tool.label} <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </div>
      {editable && (
        <div className="flex shrink-0 items-center gap-2">
          <StatusSelect
            value={status}
            label={`Status of ${step.title}`}
            disabled={busy}
            onChange={onStatus}
          />
          {saved && (
            <button
              type="button"
              onClick={onReset}
              disabled={busy}
              aria-label={`Reset ${step.title}`}
              title="Reset to automatic"
              className="text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </li>
  );
}

function StatusSelect({
  value,
  label,
  disabled,
  onChange,
}: {
  value: TaskStatus;
  label: string;
  disabled?: boolean;
  onChange: (s: TaskStatus) => void;
}) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as TaskStatus)}
        className="min-h-9 rounded-lg border border-white/15 bg-background/70 px-2 text-xs"
      >
        {TASK_STATUSES.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}
