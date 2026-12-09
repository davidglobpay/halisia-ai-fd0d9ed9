import { useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import {
  minutesLeft,
  PHOTOREAL_QUALITIES,
  PHOTOREAL_SIZES,
  type PhotorealProgress,
  type PhotorealQuality,
  type PhotorealSize,
} from "./photoreal";

export type PhotorealJob = {
  progress: PhotorealProgress | null;
  /** Seconds since the render started, set by the caller with each progress report. */
  elapsedS: number;
} | null;

export function PhotorealPanel({
  phone,
  job,
  message,
  onRender,
  onCancel,
}: {
  phone: boolean;
  job: PhotorealJob;
  message: string | null;
  onRender: (o: {
    size: PhotorealSize;
    quality: PhotorealQuality;
    cinematic: boolean;
    format: "jpeg" | "webp";
  }) => void;
  onCancel: () => void;
}) {
  const [size, setSize] = useState(PHOTOREAL_SIZES[0]);
  const [quality, setQuality] = useState(PHOTOREAL_QUALITIES[1]);
  const [cinematic, setCinematic] = useState(true);
  const [format, setFormat] = useState<"jpeg" | "webp">("jpeg");
  const p = job?.progress;
  const pct = p && p.target ? Math.min(100, Math.round((p.samples / p.target) * 100)) : 0;
  const perSecond = p && job && p.samples > 0 && job.elapsedS > 0 ? p.samples / job.elapsedS : 0;
  const mins = p ? minutesLeft(p.samples, p.target, perSecond) : null;
  const field = "min-h-10 w-full rounded-lg border border-white/15 bg-background px-2 text-xs";

  return (
    <section
      className="space-y-3 rounded-2xl border border-white/10 p-4"
      aria-labelledby="photoreal-title"
      data-testid="site-photoreal"
    >
      <h2
        id="photoreal-title"
        className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
      >
        <Camera className="h-3.5 w-3.5" aria-hidden="true" /> Photoreal picture (path traced)
      </h2>
      <p className="text-xs text-muted-foreground">
        Renders the current view with real light bouncing: soft indirect light in rooms, reflections
        in glass and polished floors, lamps glowing on walls, and an optional film lens with shallow
        depth of field. Set up the view, time of day and lighting first.
      </p>
      <div className="grid gap-2 sm:grid-cols-4">
        <label className="text-xs">
          Size
          <select
            className={field}
            value={size.key}
            onChange={(e) => setSize(PHOTOREAL_SIZES.find((s) => s.key === e.target.value) ?? size)}
          >
            {PHOTOREAL_SIZES.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          Quality
          <select
            className={field}
            value={quality.key}
            onChange={(e) =>
              setQuality(PHOTOREAL_QUALITIES.find((q) => q.key === e.target.value) ?? quality)
            }
            data-testid="site-photoreal-quality"
          >
            {PHOTOREAL_QUALITIES.map((q) => (
              <option key={q.key} value={q.key}>
                {q.label} · {q.samples} samples
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          File
          <select
            className={field}
            value={format}
            onChange={(e) => setFormat(e.target.value as "jpeg" | "webp")}
          >
            <option value="jpeg">JPEG (works everywhere)</option>
            <option value="webp">WebP (smaller)</option>
          </select>
        </label>
        <label className="flex items-end gap-2 pb-2 text-xs">
          <input
            type="checkbox"
            checked={cinematic}
            onChange={(e) => setCinematic(e.target.checked)}
          />
          Film lens (shallow focus)
        </label>
      </div>
      {!job ? (
        <button
          type="button"
          disabled={phone}
          onClick={() => onRender({ size, quality, cinematic, format })}
          data-testid="site-photoreal-render"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-medium text-primary-foreground disabled:opacity-50"
        >
          <Camera className="h-3.5 w-3.5" aria-hidden="true" />
          {phone ? "Needs a computer" : "Render photoreal picture"}
        </button>
      ) : (
        <div className="rounded-xl border border-primary/30 p-3" role="status" aria-live="polite">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {!p || p.stage === "prepare"
                ? "Preparing the scene for light tracing…"
                : `Tracing light: ${p.samples}/${p.target} samples (${pct}%)${
                    mins ? `, about ${mins} min left` : ""
                  }`}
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
        </div>
      )}
      {message && (
        <p role="status" className="text-xs text-muted-foreground">
          {message}
        </p>
      )}
    </section>
  );
}
