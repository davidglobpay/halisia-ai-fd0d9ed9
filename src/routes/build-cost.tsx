import { Link, createFileRoute } from "@tanstack/react-router";
import {
  SITE_STRUCTURES,
  readLastPassportLocation,
  siteModeSearch,
} from "@/components/halisia/model-lab/site/site-params";
import {
  DEFAULT_BUILD_SELECTION,
  comparisonTotalText,
  isFixedSizeStructure,
} from "@/lib/cost-intel";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { FINISHES, STRUCTURES, TYPOLOGIES, getBuildCost } from "@/lib/cost-intel.functions";
import { kes } from "@/lib/cost-intel";
import { Surface, SectionHeading } from "@/components/halisia/ds";
import { KENYA_COUNTY_FACTS } from "@/lib/kenya-county-facts";
import {
  countyCovers,
  priceRelevance,
  relevanceSummary,
  PRICE_STALE_MONTHS,
} from "@/lib/price-relevance";
import { countyForPoint } from "@/lib/location-validation";
import { getElevationSamples } from "@/lib/elevation.functions";
import { datasetLabel } from "@/components/halisia/model-lab/site/site-terrain";
import {
  crossSamplePoints,
  recommendBuildSystem,
  slopeFromSamples,
  structureName,
  type SystemResult,
} from "@/lib/build-recommendation";

export const Route = createFileRoute("/build-cost")({
  head: () => ({
    meta: [
      { title: "Build cost calculator — HALISIA" },
      {
        name: "description",
        content:
          "Line-item bill of quantities costed from observed material and labour prices. Totals appear only when at least 90% of lines are priced.",
      },
      { property: "og:title", content: "Build cost calculator — HALISIA" },
      {
        property: "og:description",
        content: "BoQ costed from observed prices; unpriced lines stay visible, never estimated.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BuildCostPage,
});

const label = (s: string) => s.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());

function BuildCostPage() {
  const [typology, setTypology] = useState<string>(DEFAULT_BUILD_SELECTION.typology);
  const [structure, setStructure] = useState<string>(DEFAULT_BUILD_SELECTION.structure);
  const [finish, setFinish] = useState<string>(DEFAULT_BUILD_SELECTION.finish);
  const [county, setCounty] = useState<string>("");
  const [floorArea, setFloorArea] = useState<number | null>(null);
  const [lastLoc, setLastLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [countyTouched, setCountyTouched] = useState(false);
  useEffect(() => setLastLoc(readLastPassportLocation()), []);
  // Price for the county of the last Passport point unless the user chose one.
  useEffect(() => {
    if (!lastLoc || countyTouched) return;
    const found = countyForPoint(lastLoc.lat, lastLoc.lng);
    if (found && Object.values(KENYA_COUNTY_FACTS).some((c) => c.name === found.name)) {
      setCounty(found.name);
    }
  }, [lastLoc, countyTouched]);

  // General fall of the land around the last Passport point (free elevation grid).
  const slopeQ = useQuery({
    queryKey: ["build-cost-slope", lastLoc?.lat, lastLoc?.lng],
    enabled: !!lastLoc,
    staleTime: 60 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const loc = lastLoc as { lat: number; lng: number };
      const r = await getElevationSamples({
        data: { locations: crossSamplePoints(loc.lat, loc.lng, 50) },
      });
      const [n, s, e, w] = r.elevations;
      const label = datasetLabel(r.source);
      return {
        slopePct: slopeFromSamples({ n, s, e, w }, 100),
        source: `${label.name}, ${label.resolution}`,
      };
    },
  });

  const costQ = useQuery({
    queryKey: ["build-cost", typology, structure, finish, county],
    queryFn: () =>
      getBuildCost({ data: { typology, structure, finish, county: county || undefined } }),
  });
  const comparisonQ = useQuery({
    queryKey: ["build-cost-compare", typology, finish, county],
    queryFn: () =>
      Promise.all(
        STRUCTURES.map(async (s) => ({
          structure: s,
          result: await getBuildCost({
            data: { typology, structure: s, finish, county: county || undefined },
          }),
        })),
      ),
  });

  const effectiveArea =
    (isFixedSizeStructure(structure) ? null : floorArea) ?? costQ.data?.floorAreaM2 ?? null;
  const fixedSize = isFixedSizeStructure(structure);
  const areaScale =
    !fixedSize && floorArea && costQ.data?.floorAreaM2 ? floorArea / costQ.data.floorAreaM2 : 1;

  const systems: SystemResult[] = (comparisonQ.data ?? []).map((c) => {
    const priced = c.result.costing.lines.filter((l) => l.lineTotal != null);
    return {
      structure: c.structure,
      total: c.result.costing.total,
      totalHigh: c.result.costing.totalHigh,
      totalLines: c.result.costing.totalLines,
      pricedShare: c.result.costing.pricedShare,
      pricedLines: priced.length,
      localPricedLines: county
        ? priced.filter((l) => l.price_county && countyCovers(l.price_county, county)).length
        : 0,
    };
  });
  const advice = recommendBuildSystem(systems, {
    county: county || null,
    slopePct: slopeQ.data?.slopePct ?? null,
    slopeSource: slopeQ.data?.source ?? null,
  });

  return (
    <main className="mx-auto max-w-4xl px-4 pb-28 pt-6" data-testid="build-cost-page">
      <SectionHeading
        as="h1"
        eyebrow="Cost intelligence"
        title="Build cost calculator"
        description="Line-item bill of quantities costed from observed material prices. Unpriced lines are greyed out, never estimated; no total is shown unless at least 90% of the BoQ is priced."
      />
      <p className="mt-3 text-sm">
        <Link
          to="/plot-planner"
          search={{
            typology,
            structure,
            ...(lastLoc ? { lat: lastLoc.lat.toFixed(6), lng: lastLoc.lng.toFixed(6) } : {}),
          }}
          className="underline"
          data-testid="bc-place-on-plot"
        >
          Place this house on your plot
        </Link>{" "}
        <span className="text-xs text-muted-foreground">
          Schematic massing on satellite imagery of your last Passport point; drag and rotate it.
        </span>
      </p>
      {(SITE_STRUCTURES as readonly string[]).includes(structure) && (
        <p className="mt-3 text-sm">
          <Link
            to="/model-lab"
            search={siteModeSearch(typology, structure, lastLoc, effectiveArea)}
            className="underline"
            data-testid="bc-view-3d"
          >
            View in 3D
          </Link>{" "}
          <span className="text-xs text-muted-foreground">
            {lastLoc
              ? "Schematic massing on terrain at your last Passport location — illustrative only."
              : "Schematic massing on a flat plane (no Passport location yet)."}
          </span>
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-3">
        <label className="text-xs">
          Typology
          <select
            className="ml-2 min-h-11 rounded-lg border border-white/15 bg-background px-2"
            value={typology}
            onChange={(e) => setTypology(e.target.value)}
            data-testid="bc-typology"
          >
            {TYPOLOGIES.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Structure
          <select
            className="ml-2 min-h-11 rounded-lg border border-white/15 bg-background px-2"
            value={structure}
            onChange={(e) => setStructure(e.target.value)}
            data-testid="bc-structure"
          >
            {STRUCTURES.map((s) => (
              <option key={s} value={s}>
                {structureName(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Finish
          <select
            className="ml-2 min-h-11 rounded-lg border border-white/15 bg-background px-2"
            value={finish}
            onChange={(e) => setFinish(e.target.value)}
            data-testid="bc-finish"
          >
            {FINISHES.map((f) => (
              <option key={f} value={f}>
                {label(f)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          County (pricing)
          <select
            className="ml-2 min-h-11 rounded-lg border border-white/15 bg-background px-2"
            value={county}
            onChange={(e) => {
              setCountyTouched(true);
              setCounty(e.target.value);
            }}
            data-testid="bc-county"
          >
            <option value="">National fallback</option>
            {Object.values(KENYA_COUNTY_FACTS).map((c) => (
              <option key={c.code} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Floor area (m²)
          <input
            type="number"
            min={1}
            className="ml-2 min-h-11 w-24 rounded-lg border border-white/15 bg-background px-2"
            placeholder={costQ.data?.floorAreaM2 != null ? String(costQ.data.floorAreaM2) : "—"}
            disabled={fixedSize}
            title={fixedSize ? "Container units are fixed-size" : undefined}
            onChange={(e) => setFloorArea(e.target.value ? Number(e.target.value) : null)}
            data-testid="bc-area"
          />
        </label>
      </div>

      <Surface elevation={1} className="mt-4 p-4">
        {costQ.isLoading ? (
          <p className="text-xs text-muted-foreground">Loading BoQ…</p>
        ) : !costQ.data?.lines.length ? (
          <p className="text-sm" data-testid="bc-empty">
            Not enough priced data yet
          </p>
        ) : (
          <>
            <p className="text-[11px] text-muted-foreground">
              {costQ.data.costing.pricedLines} of {costQ.data.costing.totalLines} lines priced (
              {Math.round(costQ.data.costing.pricedShare * 100)}% of BoQ priced)
              {effectiveArea ? ` · floor area ${effectiveArea} m²` : ""}
            </p>
            <PriceRelevanceBanner
              lines={costQ.data.costing.lines.filter((l) => l.price_kes != null)}
              county={county}
            />
            <div className="mt-3 -mx-4 overflow-x-auto px-4">
              <table className="w-full min-w-[560px] text-xs">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="py-1">Item</th>
                    <th className="py-1">Qty</th>
                    <th className="py-1">Unit price</th>
                    <th className="py-1">Line total</th>
                    <th className="py-1">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {costQ.data.costing.lines.map((l) => (
                    <tr
                      key={l.item_code}
                      className={l.lineTotal == null ? "opacity-40" : undefined}
                      data-testid={`bc-line-${l.item_code}`}
                    >
                      <td className="py-1">
                        {l.name ?? l.item_code}
                        {l.kind === "labour" ? (
                          <span className="ml-1 text-[10px] text-muted-foreground">(labour)</span>
                        ) : null}
                      </td>
                      <td className="py-1 font-mono">
                        {l.quantity}
                        {l.unit ? ` ${l.unit}` : ""}
                        {l.quantity_basis ? ` · ${l.quantity_basis}` : ""}
                      </td>
                      <td className="py-1 font-mono">
                        {l.price_kes != null
                          ? l.price_kes_high != null && l.price_kes_high > l.price_kes
                            ? `${kes(l.price_kes)}–${kes(l.price_kes_high)}`
                            : kes(l.price_kes)
                          : "not priced"}
                      </td>
                      <td className="py-1 font-mono">
                        {l.lineTotal != null
                          ? l.lineTotalHigh != null && l.lineTotalHigh > l.lineTotal
                            ? `${kes(l.lineTotal * areaScale)}–${kes(l.lineTotalHigh * areaScale)}`
                            : kes(l.lineTotal * areaScale)
                          : "—"}
                      </td>
                      <td className="py-1 text-muted-foreground">
                        {l.price_source ? `${l.price_source} · ${l.price_date}` : "—"}
                        {l.price_kes != null
                          ? priceRelevance({
                              observedDate: l.price_date,
                              priceCounty: l.price_county,
                              requestedCounty: county,
                            }).notes.map((n) => (
                              <span
                                key={n}
                                data-testid="bc-price-note"
                                className="ml-1 inline-block rounded-full border border-amber-400/40 bg-amber-500/10 px-1.5 text-[10px] text-amber-glow"
                              >
                                {n}
                              </span>
                            ))
                          : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {costQ.data.costing.total != null ? (
              <p className="mt-3 font-mono text-lg" data-testid="bc-total">
                Estimated total: {kes(costQ.data.costing.total * areaScale)}
                {costQ.data.costing.totalHigh != null &&
                costQ.data.costing.totalHigh > costQ.data.costing.total
                  ? ` – ${kes(costQ.data.costing.totalHigh * areaScale)}`
                  : ""}
                {areaScale !== 1 && costQ.data.floorAreaM2 ? (
                  <span className="block text-[11px] text-muted-foreground">
                    scaled pro-rata from the {costQ.data.floorAreaM2} m² template
                  </span>
                ) : null}
              </p>
            ) : (
              <p className="mt-3 text-sm" data-testid="bc-no-total">
                No total shown — less than 90% of the BoQ is priced.
              </p>
            )}
          </>
        )}
      </Surface>

      <Surface elevation={1} className="mt-4 p-4" data-testid="bc-recommendation">
        <h2 className="text-sm font-medium">
          Best option {county ? `for ${county}` : "at national prices"} ({label(typology)},{" "}
          {label(finish)} finish)
        </h2>
        {comparisonQ.isLoading ? (
          <p className="mt-2 text-xs text-muted-foreground">Comparing building systems…</p>
        ) : advice.pick ? (
          <p className="mt-2 text-sm" data-testid="bc-pick">
            <strong>{structureName(advice.pick.structure)}</strong> has the lowest priced total:{" "}
            <span className="font-mono">
              {comparisonTotalText(advice.pick.total as number, advice.pick.totalHigh, kes)}
            </span>
            .{" "}
            {advice.runnerUp
              ? advice.clearlyCheapest
                ? `Clearly below the next option, ${structureName(advice.runnerUp.structure)}.`
                : `Its price range overlaps ${structureName(advice.runnerUp.structure)}, so it is not clearly cheaper; compare quotes for both.`
              : "No other system has a priced total to compare."}
          </p>
        ) : (
          <p className="mt-2 text-sm" data-testid="bc-no-pick">
            No building system has enough priced lines for this house type yet, so none is
            recommended.
          </p>
        )}
        {!comparisonQ.isLoading && (
          <ul className="mt-3 space-y-1 text-xs" data-testid="bc-compare">
            {[...systems]
              .sort(
                (a, b) =>
                  (a.total ?? Number.MAX_SAFE_INTEGER) - (b.total ?? Number.MAX_SAFE_INTEGER),
              )
              .map((c) => (
                <li key={c.structure} className="flex flex-wrap justify-between gap-x-3">
                  <button
                    type="button"
                    className="min-h-9 text-left underline-offset-2 hover:underline"
                    onClick={() => setStructure(c.structure)}
                  >
                    {structureName(c.structure)}
                  </button>
                  <span className="font-mono">
                    {c.total != null
                      ? comparisonTotalText(c.total, c.totalHigh, kes)
                      : c.totalLines === 0
                        ? "no bill of quantities yet"
                        : `${Math.round(c.pricedShare * 100)}% priced — no total`}
                  </span>
                </li>
              ))}
          </ul>
        )}
        <h3 className="mt-4 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
          Check before you choose
        </h3>
        {slopeQ.isLoading && lastLoc ? (
          <p className="mt-1 text-xs text-muted-foreground">
            Reading the ground around your point…
          </p>
        ) : null}
        <ul className="mt-1 list-disc space-y-1 pl-4 text-xs" data-testid="bc-checks">
          {advice.checks.map((c) => (
            <li key={c.id}>{c.text}</li>
          ))}
          {!lastLoc && (
            <li>
              Open a Land Passport for your plot to add a reading of how much the ground falls.
            </li>
          )}
        </ul>
      </Surface>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Market estimate, not a valuation or a contractor's quote. Computed only from observed prices
        in the cost database.
      </p>
    </main>
  );
}

/** One line above the table: how many prices are old or from elsewhere. */
function PriceRelevanceBanner({
  lines,
  county,
}: {
  lines: Array<{ price_date?: string | null; price_county?: string | null }>;
  county: string;
}) {
  const sum = relevanceSummary(
    lines.map((l) =>
      priceRelevance({
        observedDate: l.price_date,
        priceCounty: l.price_county,
        requestedCounty: county,
      }),
    ),
  );
  const parts: string[] = [];
  if (sum.stale) parts.push(`${sum.stale} older than ${PRICE_STALE_MONTHS} months`);
  if (sum.ageing) parts.push(`${sum.ageing} between 6 and ${PRICE_STALE_MONTHS} months old`);
  if (sum.undated) parts.push(`${sum.undated} undated`);
  if (sum.elsewhere) parts.push(`${sum.elsewhere} from another county`);
  if (sum.unspecified) parts.push(`${sum.unspecified} with no recorded location`);
  if (!parts.length) return null;
  return (
    <p
      role="note"
      data-testid="bc-price-relevance"
      className="mt-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-glow"
    >
      Of {sum.priced} priced lines: {parts.join(", ")}. These are shown for reference, not as
      current local quotes{county ? "" : "; choose a county to check location"}.
    </p>
  );
}
