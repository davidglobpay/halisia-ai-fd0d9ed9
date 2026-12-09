import { useEffect, useState } from "react";
import { Box, Clapperboard, Download, Glasses, Loader2, X } from "lucide-react";
import {
  canEncodeMp4,
  COMPACT_FACTOR,
  estimateMb,
  FILM_PRESETS,
  supportsPreset,
  type FilmPreset,
  type FilmProgress,
} from "./sim-export";

export type FilmJob = { preset: FilmPreset; progress: FilmProgress | null } | null;

export function SimulationPanel({
  seconds,
  phone,
  job,
  busy3d,
  message,
  onFilm,
  onRecordFallback,
  onCancel,
  onInteractive,
  onGlb,
  onUsdz,
}: {
  seconds: number;
  phone: boolean;
  job: FilmJob;
  busy3d: boolean;
  message: string | null;
  onFilm: (p: FilmPreset) => void;
  onRecordFallback: () => void;
  onCancel: () => void;
  onInteractive: () => void;
  onGlb: () => void;
  onUsdz: () => void;
}) {
  const [supported, setSupported] = useState<Record<string, boolean> | null>(null);
  /** "compact" halves the bitrate: about half the file, still sharp on phones and YouTube. */
  const [size, setSize] = useState<"best" | "compact">("best");
  const sized = (p: FilmPreset): FilmPreset =>
    size === "compact"
      ? { ...p, key: `${p.key}-compact`, bitrate: Math.round(p.bitrate * COMPACT_FACTOR) }
      : p;
  useEffect(() => {
    let alive = true;
    if (!canEncodeMp4()) {
      setSupported({});
      return;
    }
    void Promise.all(FILM_PRESETS.map(async (p) => [p.key, await supportsPreset(p)] as const)).then(
      (r) => alive && setSupported(Object.fromEntries(r)),
    );
    return () => {
      alive = false;
    };
  }, []);
  const mp4 = supported !== null && Object.values(supported).some(Boolean);
  const running = job !== null;
  const pct =
    job?.progress && job.progress.total
      ? Math.round((job.progress.done / job.progress.total) * 100)
      : 0;

  return (
    <section
      className="space-y-3 rounded-2xl border border-white/10 p-4"
      aria-labelledby="sim-title"
      data-testid="site-simulations"
    >
      <h2
        id="sim-title"
        className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
      >
        <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" /> Films, VR and 3D downloads
      </h2>
      <p className="text-xs text-muted-foreground">
        The {seconds}-second film tour (aerial over the land, round the house, up to the door and
        through the living room) rendered frame by frame at 30 fps, with the current time of day,
        lighting and design. Files are ready to upload as they are.
      </p>

      <fieldset className="flex flex-wrap items-center gap-2 text-xs" data-testid="site-film-size">
        <legend className="sr-only">File size</legend>
        {(
          [
            ["best", "Best quality"],
            ["compact", "Smaller files (about half the size)"],
          ] as const
        ).map(([k, label]) => (
          <label
            key={k}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 ${
              size === k ? "border-primary bg-primary/15" : "border-white/15"
            }`}
          >
            <input
              type="radio"
              name="film-size"
              value={k}
              checked={size === k}
              onChange={() => setSize(k)}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </fieldset>

      <ul className="grid gap-2 sm:grid-cols-2" data-testid="site-film-presets">
        {FILM_PRESETS.map((p) => {
          const ok = supported?.[p.key] ?? false;
          const blocked = (p.desktopOnly && phone) || !ok;
          return (
            <li key={p.key}>
              <button
                type="button"
                onClick={() => onFilm(sized(p))}
                disabled={running || blocked}
                data-testid={`site-film-${p.key}`}
                className="flex w-full min-h-14 items-start gap-2 rounded-xl border border-white/15 p-2.5 text-left disabled:opacity-50"
              >
                {p.vr ? (
                  <Glasses className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Download className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0">
                  <span className="block text-sm">{p.label}</span>
                  <span className="block text-[11px] text-muted-foreground">
                    {p.platforms} · MP4 · about {estimateMb(sized(p), seconds)} MB
                    {p.desktopOnly && phone ? " · needs a computer" : ""}
                    {supported && !ok && !(p.desktopOnly && phone)
                      ? " · not supported in this browser"
                      : ""}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {supported !== null && !mp4 && (
        <div className="rounded-xl border border-amber-300/30 p-3 text-xs">
          This browser cannot make MP4 files directly. Record the film as it plays instead (WebM,
          accepted by YouTube), or use Chrome or Edge on a computer for the full set.
          <button
            type="button"
            onClick={onRecordFallback}
            disabled={running}
            className="ml-2 rounded border border-white/15 px-2 py-1"
          >
            Record the film
          </button>
        </div>
      )}

      {running && (
        <div className="rounded-xl border border-primary/30 p-3" role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {job.progress?.stage === "finish"
                ? "Finishing the file…"
                : `Rendering ${job.preset.label}: ${pct}%`}
            </span>
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-1 text-xs"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" /> Cancel
            </button>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-muted-foreground">
            Keep this tab open. 4K and 360° films take several minutes.
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onInteractive}
          disabled={busy3d || running}
          data-testid="site-interactive-3d"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
        >
          <Box className="h-3.5 w-3.5" aria-hidden="true" /> Interactive 3D page (opens in any
          browser, AR on phones)
        </button>
        <button
          type="button"
          onClick={onGlb}
          disabled={busy3d || running}
          className="min-h-10 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
        >
          3D model (.glb) for VR headsets, Blender, SketchUp
        </button>
        <button
          type="button"
          onClick={onUsdz}
          disabled={busy3d || running}
          data-testid="site-usdz-download"
          className="min-h-10 rounded-lg border border-white/15 px-3 text-xs disabled:opacity-50"
        >
          iPhone and iPad AR file (.usdz)
        </button>
      </div>
      {message && (
        <p role="status" className="text-xs text-muted-foreground">
          {message}
        </p>
      )}
      <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-muted-foreground">
        <li>
          YouTube VR: upload the 360° file as a normal video; YouTube detects the 360 metadata and
          adds look-around (it can take an hour after upload to appear).
        </li>
        <li>
          Interactive 3D in a PDF only works in Adobe Acrobat, so the PDF site pack links to the
          live 3D view instead; the interactive page and .glb carry the model itself.
        </li>
      </ul>
    </section>
  );
}
