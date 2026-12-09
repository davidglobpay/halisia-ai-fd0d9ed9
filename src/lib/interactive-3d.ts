/**
 * A single HTML file holding the 3D model, for sharing and offline review:
 * open it in any modern browser to orbit, zoom and walk round the design;
 * on phones that support it, view it in AR at real size.
 *
 * The model is embedded as base64, so the file works without HALISIA. The
 * viewer itself (Google's open-source <model-viewer>) loads from a public
 * CDN, so the first open needs an internet connection.
 */

export const MODEL_VIEWER_SRC =
  "https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer.min.js";

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    s += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(s);
}

export function interactive3dHtml(o: {
  title: string;
  subtitle?: string;
  glbBase64: string;
  /** The model is gzip-compressed; the page unpacks it (all current browsers can). */
  gzipped?: boolean;
  liveUrl?: string;
}): string {
  const title = escapeHtml(o.title);
  const sub = o.subtitle ? escapeHtml(o.subtitle) : "";
  const live = o.liveUrl && /^https:\/\//.test(o.liveUrl) ? escapeHtml(o.liveUrl) : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · HALISIA 3D</title>
<script type="module" src="${MODEL_VIEWER_SRC}"></script>
<style>
  html, body { margin: 0; height: 100%; background: #0b0f14; color: #e8edf2;
    font: 14px/1.4 system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
  header { position: fixed; top: 0; left: 0; right: 0; padding: 12px 16px; z-index: 2;
    background: linear-gradient(#0b0f14ee, #0b0f1400); }
  h1 { margin: 0; font-size: 16px; } p { margin: 2px 0 0; color: #9fb0c0; font-size: 12px; }
  a { color: #7fd1c7; }
  model-viewer { width: 100%; height: 100%; --poster-color: #0b0f14; }
  .ar { position: absolute; bottom: 16px; left: 50%; transform: translateX(-50%);
    padding: 12px 18px; border-radius: 999px; border: 0; background: #e8edf2; color: #0b0f14;
    font-weight: 600; font-size: 14px; }
  footer { position: fixed; bottom: 0; right: 0; padding: 8px 12px; color: #6b7c8c; font-size: 11px; }
</style>
</head>
<body>
<header>
  <h1>${title}</h1>
  ${sub ? `<p>${sub}</p>` : ""}
  <p>Drag to orbit · pinch or scroll to zoom · two fingers to pan${live ? ` · <a href="${live}">Open the live 3D, AR and VR view</a>` : ""}</p>
</header>
<model-viewer id="mv" alt="${title}" camera-controls touch-action="pan-y" shadow-intensity="1"
  environment-image="neutral" exposure="1" tone-mapping="aces"
  ar ar-modes="webxr scene-viewer quick-look" ar-scale="fixed" xr-environment>
  <button slot="ar-button" class="ar">View in your space (AR)</button>
</model-viewer>
<footer>Concept visualisation by HALISIA · not a survey or construction drawing</footer>
<script>
  (function () {
    var b64 = ${JSON.stringify(o.glbBase64)};
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var show = function (blob) {
      document.getElementById("mv").setAttribute("src", URL.createObjectURL(blob));
    };
    var packed = new Blob([bytes]);
    if (${o.gzipped ? "true" : "false"}) {
      new Response(packed.stream().pipeThrough(new DecompressionStream("gzip")))
        .blob()
        .then(function (b) { show(new Blob([b], { type: "model/gltf-binary" })); });
    } else {
      show(new Blob([bytes], { type: "model/gltf-binary" }));
    }
  })();
</script>
</body>
</html>`;
}
