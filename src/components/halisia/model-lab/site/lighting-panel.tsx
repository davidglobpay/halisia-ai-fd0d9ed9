import { Lightbulb } from "lucide-react";
import {
  DEFAULT_LIGHTING,
  kelvinToRgb,
  LAYERS,
  THEMES,
  withTheme,
  type LayerKey,
  type LightingState,
  type ThemeKey,
} from "./lighting-rig";

const pct = (v: number) => `${Math.round(v * 100)}%`;

function swatch(kelvin: number): string {
  const c = kelvinToRgb(kelvin);
  const h = (v: number) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export function LightingPanel({
  value,
  onChange,
  night,
  counts,
}: {
  value: LightingState;
  onChange: (s: LightingState) => void;
  night: boolean;
  counts: Record<LayerKey, number> | null;
}) {
  const set = (p: Partial<LightingState>) => onChange({ ...value, ...p });
  const setLayer = (k: LayerKey, p: Partial<LightingState["layers"][LayerKey]>) =>
    onChange({ ...value, layers: { ...value.layers, [k]: { ...value.layers[k], ...p } } });
  const on = value.mode === "on" || (value.mode === "auto" && night);

  return (
    <section
      className="space-y-3 rounded-2xl border border-white/10 p-4"
      aria-labelledby="lighting-title"
      data-testid="site-lighting"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="lighting-title"
          className="flex items-center gap-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
        >
          <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" /> Lighting
        </h2>
        <span className="text-xs text-muted-foreground" data-testid="site-lighting-status">
          {on ? "Lights on" : "Lights off"}
          {value.mode === "auto" ? " · automatic from dusk" : ""}
        </span>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="When the lights are on">
        {(
          [
            ["auto", "Automatic (dusk)"],
            ["on", "Always on"],
            ["off", "Off"],
          ] as const
        ).map(([m, label]) => (
          <button
            key={m}
            type="button"
            aria-pressed={value.mode === m}
            onClick={() => set({ mode: m })}
            data-testid={`site-lighting-mode-${m}`}
            className={`min-h-10 rounded-full border px-3 text-xs ${
              value.mode === m ? "border-primary bg-primary/15" : "border-white/15"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <label className="block text-xs">
        Brightness (all lights): {pct(value.master)}
        <input
          type="range"
          min={0}
          max={2}
          step={0.05}
          value={value.master}
          onChange={(e) => set({ master: Number(e.target.value) })}
          className="min-h-10 w-full"
          data-testid="site-lighting-master"
        />
      </label>

      <div className="grid gap-2 sm:grid-cols-2">
        {LAYERS.map((l) => {
          const layer = value.layers[l.key];
          return (
            <div key={l.key} className="rounded-xl border border-white/10 p-2.5">
              <label className="flex items-center justify-between gap-2 text-sm">
                <span>
                  {l.label}
                  <span className="block text-[11px] text-muted-foreground">
                    {l.hint}
                    {counts ? ` · ${counts[l.key]} fitting${counts[l.key] === 1 ? "" : "s"}` : ""}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={layer.on}
                  onChange={(e) => setLayer(l.key, { on: e.target.checked })}
                  aria-label={`${l.label} lighting on`}
                  data-testid={`site-lighting-${l.key}`}
                />
              </label>
              <label className="mt-1 block text-[11px] text-muted-foreground">
                <span className="sr-only">{l.label} dimmer</span>
                Dimmer {pct(layer.level)}
                <input
                  type="range"
                  min={0}
                  max={2}
                  step={0.05}
                  value={layer.level}
                  disabled={!layer.on}
                  onChange={(e) => setLayer(l.key, { level: Number(e.target.value) })}
                  className="w-full"
                />
              </label>
            </div>
          );
        })}
      </div>

      <label className="block text-xs">
        Light colour theme
        <select
          className="mt-1 min-h-10 w-full rounded-lg border border-white/15 bg-background px-2"
          value={value.theme}
          onChange={(e) => onChange(withTheme(value, e.target.value as ThemeKey))}
          data-testid="site-lighting-theme"
        >
          {THEMES.map((t) => (
            <option key={t.key} value={t.key}>
              {t.label}
            </option>
          ))}
        </select>
      </label>

      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-[200px] flex-1 text-xs">
          <span className="flex items-center gap-2">
            Colour temperature: {Math.round(value.kelvin)} K
            <span
              aria-hidden="true"
              className="inline-block h-3 w-6 rounded"
              style={{ background: swatch(value.kelvin) }}
            />
          </span>
          <input
            type="range"
            min={2200}
            max={6500}
            step={100}
            value={value.kelvin}
            onChange={(e) => set({ kelvin: Number(e.target.value) })}
            className="min-h-10 w-full"
            data-testid="site-lighting-kelvin"
          />
          <span className="flex justify-between text-[10px] text-muted-foreground">
            <span>Warm candle</span>
            <span>Cool daylight</span>
          </span>
        </label>
        <label className="text-xs">
          Feature colour
          <input
            type="color"
            value={value.feature}
            onChange={(e) => set({ feature: e.target.value, theme: "custom" })}
            className="mt-1 block h-10 w-16 rounded border border-white/15 bg-transparent"
            data-testid="site-lighting-feature-colour"
          />
        </label>
        <button
          type="button"
          onClick={() => onChange(DEFAULT_LIGHTING)}
          className="min-h-10 rounded-lg border border-white/15 px-3 text-xs"
        >
          Reset
        </button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Turn the clock to evening, or choose Always on, to see the interior lit. Phones use fewer
        real lights to stay smooth.
      </p>
    </section>
  );
}
