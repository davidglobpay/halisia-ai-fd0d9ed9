import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Calculator, Download, FileSignature, Gavel, Loader2, Plus, Trash2 } from "lucide-react";
import { FINISHES, getBuildCost, STRUCTURES, TYPOLOGIES } from "@/lib/cost-intel.functions";
import type { BoqLine } from "@/lib/cost-intel";
import {
  boqCsv,
  boqTotals,
  compareBid,
  DEFAULT_MILESTONES,
  editLine,
  paymentSchedule,
  tenderScope,
  type MilestoneDraft,
} from "@/lib/delivery";
import {
  boqLines,
  CONTRACT_STATUSES,
  createContract,
  loadDelivery,
  saveBoq,
  updateContract,
  type ContractStatus,
  type Delivery,
} from "@/lib/project-delivery";
import {
  createBidRequest,
  listProposals,
  updateBidRequestStatus,
  updateProposalStatus,
  type BidProposalRow,
} from "@/lib/bids";

const kes = (n: number | null | undefined) =>
  n == null ? "—" : `KES ${Math.round(n).toLocaleString("en-KE")}`;
const pretty = (s: string) => s.replace(/_/g, " ");
const field =
  "w-full min-h-9 rounded-lg border border-white/15 bg-background/70 px-2 text-xs disabled:opacity-60";

export function DeliveryPanel({
  projectId,
  projectName,
  county,
  canEdit,
  bidRequests,
}: {
  projectId: string;
  projectName: string;
  county: string | null;
  canEdit: boolean;
  bidRequests: Array<{ id: string; title: string; status: string }>;
}) {
  const q = useQuery({
    queryKey: ["project-delivery", projectId],
    queryFn: () => loadDelivery(projectId),
  });
  const d = q.data;
  const editable = canEdit && (d?.available ?? false);

  return (
    <section
      className="glass mt-4 rounded-2xl border border-white/10 p-4"
      aria-labelledby="delivery-title"
      data-testid="delivery-panel"
    >
      <h2 id="delivery-title" className="text-sm font-semibold">
        Cost, tender & contract
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Price a bill of quantities from recorded Kenyan rates, invite contractors to bid against it,
        then record the contract and its stage payments.
      </p>
      {q.isSuccess && !d?.available && (
        <p className="mt-2 text-xs text-amber-200" role="note">
          Saving switches on once the latest database update is applied. You can still price a BOQ
          below.
        </p>
      )}
      {q.isLoading ? (
        <p className="mt-3 text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <BoqSection projectId={projectId} county={county} delivery={d} editable={editable} />
          <TenderSection
            projectId={projectId}
            projectName={projectName}
            county={county}
            delivery={d}
            canEdit={canEdit}
            bidRequests={bidRequests}
          />
          <ContractSection projectId={projectId} delivery={d} editable={editable} />
        </>
      )}
    </section>
  );
}

// ----------------------------------------------------------------- BOQ

function BoqSection({
  projectId,
  county,
  delivery,
  editable,
}: {
  projectId: string;
  county: string | null;
  delivery: Delivery | undefined;
  editable: boolean;
}) {
  const qc = useQueryClient();
  const saved = delivery?.boq ?? null;
  const [spec, setSpec] = useState({
    typology: saved?.typology ?? "3br",
    structure: saved?.structure ?? "masonry_block",
    finish: saved?.finish ?? "standard",
  });
  const [lines, setLines] = useState<BoqLine[]>(() => boqLines(saved?.lines));
  const [contingency, setContingency] = useState<number>(saved?.contingency_pct ?? 10);
  const [showLines, setShowLines] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!saved) return;
    setSpec({ typology: saved.typology, structure: saved.structure, finish: saved.finish });
    setLines(boqLines(saved.lines));
    setContingency(Number(saved.contingency_pct));
  }, [saved]);

  const price = useMutation({
    mutationFn: () => getBuildCost({ data: { ...spec, county: county ?? undefined } }),
    onSuccess: (r) => {
      setLines(r.lines);
      setShowLines(true);
      setMsg(r.lines.length ? null : "No BOQ template exists yet for that combination.");
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not price the BOQ."),
  });
  const totals = useMemo(() => boqTotals(lines, contingency), [lines, contingency]);
  const save = useMutation({
    mutationFn: () =>
      saveBoq({
        projectId,
        ...spec,
        county,
        lines,
        contingencyPct: totals.contingencyPct,
        total: totals.total,
        totalHigh: totals.totalHigh,
        pricedShare: totals.costing.pricedShare,
      }),
    onSuccess: () => {
      setMsg("BOQ saved to the project.");
      void qc.invalidateQueries({ queryKey: ["project-delivery", projectId] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not save."),
  });

  const download = () => {
    const blob = new Blob([boqCsv(lines)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `boq-${spec.typology}-${spec.structure}-${spec.finish}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mt-4" data-testid="boq-section">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Calculator className="h-3.5 w-3.5" aria-hidden="true" /> Bill of quantities
      </h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-4">
        <label className="text-xs">
          Size
          <select
            className={field}
            value={spec.typology}
            onChange={(e) => setSpec((s) => ({ ...s, typology: e.target.value }))}
          >
            {TYPOLOGIES.map((t) => (
              <option key={t} value={t}>
                {t === "bedsitter" ? "Bedsitter" : t.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Structure
          <select
            className={field}
            value={spec.structure}
            onChange={(e) => setSpec((s) => ({ ...s, structure: e.target.value }))}
          >
            {STRUCTURES.map((t) => (
              <option key={t} value={t}>
                {pretty(t)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Finish
          <select
            className={field}
            value={spec.finish}
            onChange={(e) => setSpec((s) => ({ ...s, finish: e.target.value }))}
          >
            {FINISHES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end">
          <button
            type="button"
            onClick={() => price.mutate()}
            disabled={price.isPending}
            className="inline-flex min-h-9 w-full items-center justify-center gap-1 rounded-lg border border-white/15 px-3 text-xs"
          >
            {price.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : null}
            {lines.length ? "Re-price from latest rates" : "Price it"}
          </button>
        </div>
      </div>

      {lines.length > 0 && (
        <div
          className="mt-3 rounded-lg border border-white/10 p-3 text-sm"
          data-testid="boq-totals"
        >
          <dl className="grid gap-1 sm:grid-cols-2">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Priced lines</dt>
              <dd>
                {totals.costing.pricedLines}/{totals.costing.totalLines} (
                {Math.round(totals.costing.pricedShare * 100)}%)
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">Subtotal</dt>
              <dd>
                {totals.subtotal == null
                  ? "Not enough priced data yet"
                  : totals.subtotalHigh && totals.subtotalHigh !== totals.subtotal
                    ? `${kes(totals.subtotal)} – ${kes(totals.subtotalHigh)}`
                    : kes(totals.subtotal)}
              </dd>
            </div>
            <label className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Contingency %</span>
              <input
                type="number"
                min={0}
                max={50}
                step={1}
                value={contingency}
                onChange={(e) => setContingency(Number(e.target.value))}
                className="w-20 min-h-8 rounded-lg border border-white/15 bg-background/70 px-2 text-right text-xs"
              />
            </label>
            <div className="flex justify-between gap-2 font-medium">
              <dt>Total with contingency</dt>
              <dd>
                {totals.total == null
                  ? "—"
                  : totals.totalHigh && totals.totalHigh !== totals.total
                    ? `${kes(totals.total)} – ${kes(totals.totalHigh)}`
                    : kes(totals.total)}
              </dd>
            </div>
          </dl>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowLines((v) => !v)}
              aria-expanded={showLines}
              className="min-h-8 rounded-lg border border-white/15 px-3 text-xs"
            >
              {showLines ? "Hide lines" : "Show and edit lines"}
            </button>
            <button
              type="button"
              onClick={download}
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-white/15 px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> CSV for your QS
            </button>
            {editable && (
              <button
                type="button"
                onClick={() => save.mutate()}
                disabled={save.isPending}
                className="min-h-8 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-60"
              >
                Save BOQ to project
              </button>
            )}
            {saved && (
              <span className="text-[11px] text-muted-foreground">
                Saved {new Date(saved.updated_at).toLocaleDateString("en-KE")}
              </span>
            )}
          </div>
          {showLines && (
            <div className="mt-3 max-h-96 overflow-auto">
              <table className="w-full text-xs">
                <thead className="text-left text-muted-foreground">
                  <tr>
                    <th className="py-1 pr-2 font-medium">Item</th>
                    <th className="py-1 pr-2 font-medium">Qty</th>
                    <th className="py-1 pr-2 font-medium">Rate (KES)</th>
                    <th className="py-1 pr-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {totals.costing.lines.map((l, i) => (
                    <tr key={`${l.item_code}-${i}`} className="border-t border-white/5 align-top">
                      <td className="py-1 pr-2">
                        {l.name ?? l.item_code}
                        <span className="block text-[10px] text-muted-foreground">
                          {l.unit ?? ""} · {l.price_source ?? "unpriced"}
                        </span>
                      </td>
                      <td className="py-1 pr-2">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Quantity of ${l.name ?? l.item_code}`}
                          value={l.quantity}
                          onChange={(e) =>
                            setLines((ls) => editLine(ls, i, { quantity: Number(e.target.value) }))
                          }
                          className="w-20 rounded border border-white/10 bg-background/70 px-1"
                        />
                      </td>
                      <td className="py-1 pr-2">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Rate for ${l.name ?? l.item_code}`}
                          value={l.price_kes ?? ""}
                          placeholder="unpriced"
                          onChange={(e) =>
                            setLines((ls) =>
                              editLine(ls, i, {
                                price_kes: e.target.value === "" ? null : Number(e.target.value),
                              }),
                            )
                          }
                          className="w-24 rounded border border-white/10 bg-background/70 px-1"
                        />
                      </td>
                      <td className="py-1 pr-2 text-right">{kes(l.lineTotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-2 text-[11px] text-muted-foreground">
            A template BOQ priced from recorded supplier, quote and labour rates. Totals appear only
            when at least 90% of lines are priced. A quantity surveyor's full BOQ for your drawings
            replaces it.
          </p>
        </div>
      )}
      {msg && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {msg}
        </p>
      )}
    </div>
  );
}

// -------------------------------------------------------------- tender

function TenderSection({
  projectId,
  projectName,
  county,
  delivery,
  canEdit,
  bidRequests,
}: {
  projectId: string;
  projectName: string;
  county: string | null;
  delivery: Delivery | undefined;
  canEdit: boolean;
  bidRequests: Array<{ id: string; title: string; status: string }>;
}) {
  const qc = useQueryClient();
  const boq = delivery?.boq ?? null;
  const [msg, setMsg] = useState<string | null>(null);
  const ids = bidRequests.map((b) => b.id);

  const proposalsQ = useQuery({
    queryKey: ["project-proposals", projectId, ids.join(",")],
    queryFn: async () => {
      const all = await Promise.all(ids.map((id) => listProposals(id)));
      return all.flat();
    },
    enabled: ids.length > 0,
  });

  const invite = useMutation({
    mutationFn: () =>
      createBidRequest({
        project_id: projectId,
        title: `${projectName} — main building works`,
        category: "construction",
        county,
        scope: boq
          ? tenderScope({
              typology: boq.typology,
              structure: boq.structure,
              finish: boq.finish,
              county,
              lineCount: boqLines(boq.lines).length,
            })
          : `Main building works for ${projectName}. Please quote a lump sum and a programme in days.`,
        budget_min: boq?.total_kes ?? null,
        budget_max: boq?.total_high_kes ?? boq?.total_kes ?? null,
        currency: "KES",
      }),
    onSuccess: () => {
      setMsg("Bid request posted. Contractors on HALISIA can now quote.");
      void qc.invalidateQueries({ queryKey: ["project-links", projectId] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not post the bid request."),
  });

  const decide = useMutation({
    mutationFn: async ({ p, accept }: { p: BidProposalRow; accept: boolean }) => {
      await updateProposalStatus(p.id, accept ? "accepted" : "shortlisted");
      if (accept) await updateBidRequestStatus(p.bid_request_id, "awarded");
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["project-proposals", projectId] });
      void qc.invalidateQueries({ queryKey: ["project-links", projectId] });
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not update the bid."),
  });

  const proposals = proposalsQ.data ?? [];
  return (
    <div className="mt-5" data-testid="tender-section">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Gavel className="h-3.5 w-3.5" aria-hidden="true" /> Contractor bids
      </h3>
      {bidRequests.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">No bid requests for this project yet.</p>
      ) : (
        <ul className="mt-1 space-y-1 text-sm">
          {bidRequests.map((b) => (
            <li key={b.id}>
              {b.title} <span className="text-xs text-muted-foreground">· {b.status}</span>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <button
          type="button"
          onClick={() => invite.mutate()}
          disabled={invite.isPending}
          className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-60"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          {boq ? "Invite bids against the saved BOQ" : "Invite contractor bids"}
        </button>
      )}

      {proposals.length > 0 && (
        <table className="mt-3 w-full text-xs" data-testid="proposals-table">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-1 pr-2 font-medium">Contractor</th>
              <th className="py-1 pr-2 font-medium">Price</th>
              <th className="py-1 pr-2 font-medium">Programme</th>
              <th className="py-1 pr-2 font-medium">Against BOQ</th>
              <th className="py-1 font-medium" />
            </tr>
          </thead>
          <tbody>
            {proposals.map((p) => {
              const check = compareBid(
                p.amount == null ? null : Number(p.amount),
                boq?.total_kes == null ? null : Number(boq.total_kes),
                boq?.total_high_kes == null ? null : Number(boq.total_high_kes),
              );
              return (
                <tr key={p.id} className="border-t border-white/5 align-top">
                  <td className="py-1.5 pr-2">
                    {p.company_name}
                    <span className="block text-[10px] text-muted-foreground">{p.status}</span>
                  </td>
                  <td className="py-1.5 pr-2">{kes(p.amount == null ? null : Number(p.amount))}</td>
                  <td className="py-1.5 pr-2">
                    {p.timeline_days ? `${p.timeline_days} days` : "—"}
                  </td>
                  <td
                    className={`py-1.5 pr-2 ${
                      check?.tone === "low"
                        ? "text-orange-300"
                        : check?.tone === "high"
                          ? "text-amber-300"
                          : "text-emerald-300"
                    }`}
                  >
                    {check
                      ? `${check.deltaPct > 0 ? "+" : ""}${check.deltaPct}% · ${check.note}`
                      : "—"}
                  </td>
                  <td className="py-1.5 whitespace-nowrap">
                    {canEdit && p.status !== "accepted" && (
                      <>
                        <button
                          type="button"
                          onClick={() => decide.mutate({ p, accept: false })}
                          className="mr-1 rounded border border-white/15 px-2 py-0.5"
                        >
                          Shortlist
                        </button>
                        <button
                          type="button"
                          onClick={() => decide.mutate({ p, accept: true })}
                          className="rounded bg-primary px-2 py-0.5 text-primary-foreground"
                        >
                          Accept
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {msg && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {msg}
        </p>
      )}
    </div>
  );
}

// ------------------------------------------------------------ contract

function ContractSection({
  projectId,
  delivery,
  editable,
}: {
  projectId: string;
  delivery: Delivery | undefined;
  editable: boolean;
}) {
  const qc = useQueryClient();
  const contracts = delivery?.contracts ?? [];
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [nca, setNca] = useState("");
  const [sum, setSum] = useState<number>(Number(delivery?.boq?.total_kes ?? 0) || 0);
  const [retention, setRetention] = useState(10);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [stages, setStages] = useState<MilestoneDraft[]>(DEFAULT_MILESTONES);
  const [msg, setMsg] = useState<string | null>(null);
  const schedule = paymentSchedule(sum, stages, retention);

  const refresh = () => qc.invalidateQueries({ queryKey: ["project-delivery", projectId] });
  const create = useMutation({
    mutationFn: () =>
      createContract(
        {
          project_id: projectId,
          bid_request_id: null,
          bid_proposal_id: null,
          contractor_name: name,
          contractor_nca_no: nca.trim() || null,
          scope: null,
          contract_sum_kes: sum,
          retention_pct: retention,
          signed_on: null,
          start_on: start || null,
          completion_on: end || null,
        },
        schedule.rows.map((r) => ({ title: r.title, share_pct: r.share_pct, amount_kes: r.gross })),
      ),
    onSuccess: () => {
      setCreating(false);
      setMsg("Contract recorded with its payment stages.");
      void refresh();
    },
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not save the contract."),
  });
  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: ContractStatus }) =>
      updateContract(id, {
        status,
        ...(status === "signed" ? { signed_on: new Date().toISOString().slice(0, 10) } : {}),
      }),
    onSuccess: () => void refresh(),
    onError: (e) => setMsg(e instanceof Error ? e.message : "Could not update."),
  });

  const canCreate = name.trim().length > 0 && sum > 0 && schedule.balanced;

  return (
    <div className="mt-5" data-testid="contract-section">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <FileSignature className="h-3.5 w-3.5" aria-hidden="true" /> Building contract
      </h3>
      {contracts.length === 0 && !creating && (
        <p className="mt-1 text-sm text-muted-foreground">No contract recorded yet.</p>
      )}
      <ul className="mt-1 space-y-2">
        {contracts.map((c) => (
          <li key={c.id} className="rounded-lg border border-white/10 p-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <span className="font-medium">{c.contractor_name}</span>
                {c.contractor_nca_no ? (
                  <span className="text-xs text-muted-foreground">
                    {" "}
                    · NCA {c.contractor_nca_no}
                  </span>
                ) : null}
                <span className="block text-xs text-muted-foreground">
                  {kes(c.contract_sum_kes)} · retention {c.retention_pct}%
                  {c.start_on ? ` · ${c.start_on} → ${c.completion_on ?? "?"}` : ""}
                </span>
              </span>
              <label>
                <span className="sr-only">Contract status</span>
                <select
                  className={`${field} w-40`}
                  value={c.status}
                  disabled={!editable}
                  onChange={(e) =>
                    setStatus.mutate({ id: c.id, status: e.target.value as ContractStatus })
                  }
                >
                  {CONTRACT_STATUSES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </li>
        ))}
      </ul>

      {editable && !creating && (
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="mt-2 inline-flex min-h-9 items-center gap-1 rounded-lg border border-white/15 px-3 text-xs"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Record a contract
        </button>
      )}

      {creating && (
        <div className="mt-2 rounded-lg border border-white/10 p-3" data-testid="contract-form">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs sm:col-span-2">
              Contractor
              <input
                className={field}
                value={name}
                maxLength={160}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="text-xs">
              NCA registration no.
              <input
                className={field}
                value={nca}
                maxLength={60}
                onChange={(e) => setNca(e.target.value)}
              />
            </label>
            <label className="text-xs">
              Contract sum (KES)
              <input
                type="number"
                min={0}
                className={field}
                value={sum || ""}
                onChange={(e) => setSum(Number(e.target.value))}
              />
            </label>
            <label className="text-xs">
              Retention %
              <input
                type="number"
                min={0}
                max={20}
                className={field}
                value={retention}
                onChange={(e) => setRetention(Number(e.target.value))}
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">
                Start
                <input
                  type="date"
                  className={field}
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                />
              </label>
              <label className="text-xs">
                Finish
                <input
                  type="date"
                  className={field}
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
            </div>
          </div>

          <table className="mt-3 w-full text-xs">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-1 pr-2 font-medium">Stage</th>
                <th className="py-1 pr-2 font-medium">%</th>
                <th className="py-1 pr-2 text-right font-medium">Gross</th>
                <th className="py-1 pr-2 text-right font-medium">Retention</th>
                <th className="py-1 pr-2 text-right font-medium">Pay</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {schedule.rows.map((r, i) => (
                <tr key={i} className="border-t border-white/5">
                  <td className="py-1 pr-2">
                    <input
                      aria-label={`Stage ${i + 1} name`}
                      value={r.title}
                      maxLength={160}
                      onChange={(e) =>
                        setStages((s) =>
                          s.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)),
                        )
                      }
                      className="w-full rounded border border-white/10 bg-background/70 px-1"
                    />
                  </td>
                  <td className="py-1 pr-2">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      aria-label={`Stage ${i + 1} share`}
                      value={r.share_pct}
                      onChange={(e) =>
                        setStages((s) =>
                          s.map((x, j) =>
                            j === i ? { ...x, share_pct: Number(e.target.value) } : x,
                          ),
                        )
                      }
                      className="w-16 rounded border border-white/10 bg-background/70 px-1"
                    />
                  </td>
                  <td className="py-1 pr-2 text-right">{kes(r.gross)}</td>
                  <td className="py-1 pr-2 text-right">{kes(r.retention)}</td>
                  <td className="py-1 pr-2 text-right">{kes(r.net)}</td>
                  <td>
                    <button
                      type="button"
                      aria-label={`Remove stage ${r.title}`}
                      onClick={() => setStages((s) => s.filter((_, j) => j !== i))}
                      className="text-muted-foreground hover:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              onClick={() => setStages((s) => [...s, { title: "New stage", share_pct: 0 }])}
              className="rounded border border-white/15 px-2 py-1"
            >
              Add stage
            </button>
            <span className={schedule.balanced ? "text-muted-foreground" : "text-amber-300"}>
              Stages total {schedule.sharesTotal}%{schedule.balanced ? "" : " — must be 100%"} ·
              retention held {kes(schedule.retentionTotal)}
            </span>
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            The stage split is a common starting template; agree your own with the contractor and
            your quantity surveyor. Retention is released after the defects period.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() => create.mutate()}
              disabled={!canCreate || create.isPending}
              className="min-h-9 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50"
            >
              Save contract
            </button>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="min-h-9 rounded-lg border border-white/15 px-3 text-xs"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p role="status" className="mt-2 text-xs text-muted-foreground">
          {msg}
        </p>
      )}
    </div>
  );
}
