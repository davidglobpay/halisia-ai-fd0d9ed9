import { useEffect, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { USDZExporter } from "three/examples/jsm/exporters/USDZExporter.js";
import { KitButton } from "@/components/halisia/ds/button";

/**
 * iPhone and iPad AR for a gallery model. Safari has no web AR, so AR on
 * Apple devices goes through Quick Look, which needs a USDZ file. None is
 * published for these models, so this builds one on the phone from the same
 * GLB the viewer shows, without touching the viewer itself.
 */
export function QuickLookMaker({
  glbUrl,
  groundOffsetM,
  name,
}: {
  glbUrl: string;
  groundOffsetM: number;
  name: string;
}) {
  const [state, setState] = useState<"idle" | "busy" | "ready" | "failed">("idle");
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A different model needs a new file.
  useEffect(() => {
    setState("idle");
    setError(null);
    setUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
  }, [glbUrl]);
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );

  const make = async () => {
    setState("busy");
    setError(null);
    try {
      const gltf = await new GLTFLoader().loadAsync(glbUrl);
      const root = new THREE.Group();
      gltf.scene.position.y += groundOffsetM;
      root.add(gltf.scene);
      root.updateMatrixWorld(true);
      const usdz = await new USDZExporter().parseAsync(root);
      setUrl(URL.createObjectURL(new Blob([usdz as BlobPart], { type: "model/vnd.usdz+zip" })));
      setState("ready");
    } catch (err) {
      setError(
        `The iPhone AR file could not be made: ${(err as Error)?.message ?? "export failed"}`,
      );
      setState("failed");
    }
  };

  return (
    <div className="flex w-full flex-wrap items-center gap-2" data-testid="gallery-quicklook">
      {state !== "ready" && (
        <KitButton size="sm" onClick={() => void make()} disabled={state === "busy"}>
          {state === "busy" ? "Making the AR file…" : "Make iPhone AR file"}
        </KitButton>
      )}
      {url && (
        <a rel="ar" href={url} className="font-semibold text-primary underline">
          {/* Quick Look opens only from a link that wraps an image. */}
          <img
            alt=""
            width={1}
            height={1}
            src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E"
          />
          View {name} in AR (Quick Look)
        </a>
      )}
      {error && (
        <p role="alert" className="w-full text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
