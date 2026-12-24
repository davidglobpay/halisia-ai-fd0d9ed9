/** SSR-safe wrappers: three.js and Cesium load only in the browser, after mount. */
import { Suspense, lazy, useEffect, useState, type ComponentProps } from "react";

const OpenInternal = lazy(() => import("./open-viewer.internal"));
const PhotorealInternal = lazy(() => import("./photoreal-viewer.internal"));

function Placeholder({ text }: { text: string }) {
  return (
    <div className="flex h-[65vh] min-h-[380px] items-center justify-center rounded-2xl border border-white/10 bg-black/20 text-sm text-muted-foreground">
      {text}
    </div>
  );
}

function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

export function OpenNeighbourhoodViewer(props: ComponentProps<typeof OpenInternal>) {
  const mounted = useMounted();
  const fallback = <Placeholder text="Preparing the 3D neighbourhood…" />;
  if (!mounted) return fallback;
  return (
    <Suspense fallback={fallback}>
      <OpenInternal {...props} />
    </Suspense>
  );
}

export function PhotorealNeighbourhoodViewer(props: ComponentProps<typeof PhotorealInternal>) {
  const mounted = useMounted();
  const fallback = <Placeholder text="Preparing Google's photoreal view…" />;
  if (!mounted) return fallback;
  return (
    <Suspense fallback={fallback}>
      <PhotorealInternal {...props} />
    </Suspense>
  );
}
