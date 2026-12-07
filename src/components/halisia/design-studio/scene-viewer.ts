/** Google Scene Viewer needs an absolute https address for the model. */
export function sceneViewerIntent(glbUrl: string, origin?: string): string {
  const base =
    origin ??
    (typeof window !== "undefined" ? window.location.origin : "https://halisia-ai.lovable.app");
  const abs = /^https?:\/\//i.test(glbUrl) ? glbUrl : new URL(glbUrl, base).toString();
  return `intent://arvr.google.com/scene-viewer/1.0?file=${encodeURIComponent(abs)}&mode=ar_preferred#Intent;scheme=https;package=com.google.ar.core;action=android.intent.action.VIEW;S.browser_fallback_url=${encodeURIComponent(abs)};end;`;
}
