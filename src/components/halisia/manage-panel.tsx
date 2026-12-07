import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Home, Plus, Trash2, Wrench } from "lucide-react";
import { nextDue, TYPICAL_MAINTENANCE } from "@/lib/build-manage";
import {
  addMaintenance,
  deleteMaintenance,
  loadSite,
  seedMaintenance,
  updateMaintenance,
} from "@/lib/project-site";

const field =
  "min-h-9 rounded-lg border border-white/15 bg-background/70 px-2 text-xs disabled:opacity-60";

export function ManagePanel({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["project-site", projectId], queryFn: () => loadSite(projectId) });
  const [msg, setMsg] = useState<string | null>(null);
  const [item, setItem] = useState("");
  const [months, setMonths] = useState(12);
  const available = q.data?.available ?? false;
  const editable = canEdit && available;
  const now = new Date();
  const rows = (q.data?.maintenance ?? [])
    .map((m) => ({ m, due: nextDue(m.last_done_on, m.interval_months, now) }))
    .sort((a, b) => {
      const order = { overdue: 0, never: 1, soon: 2, ok: 3 } as const;
      return (
        order[a.due.state] - order[b.due.state] || (a.due.daysLeft ?? 0) - (b.due.daysLeft ?? 0)
      );
    });
  const overdue = rows.filter((r) => r.due.state === "overdue").length;

  const refresh = () => qc.invalidateQueries({ queryKey: ["project-site", projectId] });
  const fail = (e: unknown) => setMsg(e instanceof Error ? e.message : "Could not save.");
  const seed = useMutation({
    mutationFn: () => seedMaintenance(projectId, TYPICAL_MAINTENANCE),
    onSuccess: () => void refresh(),
    onError: fail,
  });
  const add = useMutation({
    mutationFn: () => addMaintenance(projectId, item, months),
    onSuccess: () => {
      setItem("");
      void refresh();
    },
    onError: fail,
  });
  const done = useMutation({
    mutationFn: (id: string) =>
      updateMaintenance(id, { last_done_on: new Date().toISOString().slice(0, 10) }),
    onSuccess: () => void refresh(),
    onError: fail,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteMaintenance(id),
    onSuccess: () => void refresh(),
    onError: fail,
  });

  return (
    <section
      className="glass mt-4 rounded-2xl border border-white/10 p-4"
      aria-labelledby="manage-title"
      data-testid="manage-panel"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="manage-title" className="flex items-center gap-1.5 text-sm font-semibold">
          <Home className="h-4 w-4" aria-hidden="true" /> Manage & maintain
        </h2>
        {rows.length > 0 && (
          <span className={`text-xs ${overdue ? "text-amber-300" : "text-muted-foreground"}`}>
            {overdue ? `${overdue} overdue · ` : ""}
            {rows.length} items
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        A maintenance plan for the finished property. Letting it?{" "}
        <a href="/rentals" className="underline underline-offset-2">
          Rentals
        </a>{" "}
        handles listings and tenants;{" "}
        <a href="/connections" className="underline underline-offset-2">
          Connections
        </a>{" "}
        finds a property manager.
      </p>
      {q.isSuccess && !available && (
        <p className="mt-2 text-xs text-amber-200" role="note">
          Saving switches on once the latest database update is applied.
        </p>
      )}

      {rows.length === 0 ? (
        <div className="mt-3">
          <p className="text-sm text-muted-foreground">No maintenance plan yet.</p>
          {editable && (
            <button
              type="button"
              onClick={() => seed.mutate()}
              disabled={seed.isPending}
              className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/15 px-3 text-xs"
            >
              <Wrench className="h-3.5 w-3.5" aria-hidden="true" /> Start from a typical home plan
            </button>
          )}
        </div>
      ) : (
        <ul className="mt-3 divide-y divide-white/5" data-testid="maintenance-list">
          {rows.map(({ m, due }) => (
            <li key={m.id} className="flex flex-col gap-1 py-2 sm:flex-row sm:items-center">
              <span className="min-w-0 flex-1 text-sm">
                {m.item}
                <span className="block text-[11px] text-muted-foreground">
                  every {m.interval_months} month{m.interval_months === 1 ? "" : "s"}
                  {m.last_done_on ? ` · last done ${m.last_done_on}` : ""}
                  {m.notes ? ` · ${m.notes}` : ""}
                </span>
              </span>
              <span
                className={`flex items-center gap-1 text-xs ${
                  due.state === "overdue"
                    ? "text-amber-300"
                    : due.state === "soon"
                      ? "text-sky-300"
                      : "text-muted-foreground"
                }`}
              >
                <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                {due.state === "never"
                  ? "not yet recorded"
                  : due.state === "overdue"
                    ? `overdue by ${-(due.daysLeft ?? 0)} days`
                    : `due ${due.dueOn}`}
              </span>
              {editable && (
                <span className="flex items-center gap-2 sm:ml-3">
                  <button
                    type="button"
                    onClick={() => done.mutate(m.id)}
                    className="rounded border border-white/15 px-2 py-0.5 text-[11px]"
                  >
                    Done today
                  </button>
                  <button
                    type="button"
                    onClick={() => remove.mutate(m.id)}
                    aria-label={`Remove ${m.item}`}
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
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (item.trim()) add.mutate();
          }}
        >
          <label className="min-w-0 flex-1">
            <span className="sr-only">Maintenance item</span>
            <input
              className={`${field} w-full`}
              value={item}
              maxLength={160}
              placeholder="Add an item, e.g. Gate motor service"
              onChange={(e) => setItem(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-1 text-xs">
            every
            <input
              type="number"
              min={1}
              max={240}
              className={`${field} w-16`}
              value={months}
              onChange={(e) =>
                setMonths(Math.min(240, Math.max(1, Math.round(Number(e.target.value) || 1))))
              }
            />
            months
          </label>
          <button
            type="submit"
            disabled={!item.trim() || add.isPending}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add
          </button>
        </form>
      )}
      <p className="mt-3 text-[11px] text-muted-foreground">
        Intervals are typical starting points; follow the manufacturer and your service provider
        where they differ.
      </p>
      {msg && (
        <p role="alert" className="mt-2 text-xs text-red-300">
          {msg}
        </p>
      )}
    </section>
  );
}
