import { useEffect, useRef, useState } from "react";
import { loadCesium } from "@/lib/cesium-loader";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CesiumNS = any;

/**
 * Google Photorealistic 3D Tiles, streamed live in CesiumJS. Google's terms
 * allow live display only: no download, caching, offline use, measurement or
 * export, and Google's logo and data credits must stay visible (Cesium's
 * on-screen credits show them). Nothing here saves or reads geometry back.
 */
export default function PhotorealNeighbourhoodViewer({
  lat,
  lng,
  radiusM,
  apiKey,
}: {
  lat: number;
  lng: number;
  radiusM: number;
  apiKey: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let viewer: any = null;
    loadCesium()
      .then(async (C) => {
        if (cancelled || !el.current) return;
        const Cesium = C as CesiumNS;
        Cesium.Ion.defaultAccessToken = "";
        viewer = new Cesium.Viewer(el.current, {
          globe: false,
          baseLayer: false,
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: false,
          navigationHelpButton: false,
          animation: false,
          timeline: false,
          fullscreenButton: false,
          infoBox: false,
          selectionIndicator: false,
          requestRenderMode: true,
        });
        viewer.scene.skyAtmosphere.show = true;
        Cesium.GoogleMaps.defaultApiKey = apiKey;
        const tileset = await Cesium.createGooglePhotorealistic3DTileset(apiKey, {
          showCreditsOnScreen: true,
        });
        if (cancelled) return;
        viewer.scene.primitives.add(tileset);

        // Look at the point from the south-east, above the rooftops.
        const look = (height: number) => {
          const centre = Cesium.Cartesian3.fromDegrees(lng, lat, height);
          viewer.camera.lookAt(
            centre,
            new Cesium.HeadingPitchRange(
              Cesium.Math.toRadians(-30),
              Cesium.Math.toRadians(-35),
              radiusM * 2.2,
            ),
          );
          viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
          viewer.scene.requestRender();
        };
        look(1600);
        setState("ready");
        // Find the real ground height once tiles stream in, then re-aim.
        try {
          const [carto] = await Promise.race([
            viewer.scene.sampleHeightMostDetailed([Cesium.Cartographic.fromDegrees(lng, lat)]),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("slow")), 12_000)),
          ]);
          if (!cancelled && carto && Number.isFinite(carto.height)) look(carto.height);
        } catch {
          /* keep the first view */
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState("error");
        setError(
          `Google's photoreal city could not load: ${(err as Error)?.message ?? "unknown error"}. ` +
            "Check that the key has the Map Tiles API enabled, billing set up, and this website allowed.",
        );
      });
    return () => {
      cancelled = true;
      try {
        viewer?.destroy();
      } catch {
        /* already gone */
      }
    };
  }, [lat, lng, radiusM, apiKey]);

  return (
    <div className="grid gap-2" data-testid="neighbourhood-photoreal-viewer">
      <div className="relative h-[65vh] min-h-[380px] overflow-hidden rounded-2xl border border-white/10 bg-black/40">
        <div ref={el} className="absolute inset-0" />
        {state === "loading" && (
          <div className="absolute inset-0 flex items-center justify-center text-sm text-white">
            Loading Google's photoreal city…
          </div>
        )}
      </div>
      {error && <p className="text-sm text-amber-400">{error}</p>}
      <p className="text-xs text-muted-foreground">
        Drag to turn, right-drag or pinch to tilt and zoom. If you see no buildings, Google has no
        photoreal coverage here yet; use the open-data view instead. Google's logo and credits stay
        in the corner, as Google requires.
      </p>
    </div>
  );
}
