import { useEffect, type RefObject } from "react";

type UAData = { brands?: Array<{ brand: string }> };

/**
 * Bends the page behind one small glass element, like the rim of a lens.
 *
 * Only Chromium applies an SVG filter to a backdrop. Safari accepts the CSS
 * and then draws nothing, so support cannot be detected with @supports: every
 * other browser keeps the blurred glass from styles.css. Use it on one or two
 * small controls, never on content cards.
 */
export function useLiquidLens(ref: RefObject<HTMLElement | null>, id: string) {
  useEffect(() => {
    const el = ref.current;
    const ua = (navigator as Navigator & { userAgentData?: UAData }).userAgentData;
    if (!el || !ua?.brands?.some((b) => b.brand === "Chromium")) return;
    if (window.matchMedia?.("(prefers-reduced-transparency: reduce)").matches) return;

    const holder = document.createElement("div");
    holder.setAttribute("aria-hidden", "true");
    holder.style.cssText = "position:absolute;width:0;height:0;overflow:hidden";
    document.body.append(holder);

    const draw = () => {
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      const canvas = document.createElement("canvas");
      const g = canvas.getContext("2d");
      if (!w || !h || !g) return;
      canvas.width = w;
      canvas.height = h;
      const r = h / 2;
      const rim = Math.min(26, r);
      const map = g.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const cx = Math.min(Math.max(x + 0.5, r), w - r);
          const dx = x + 0.5 - cx;
          const dy = y + 0.5 - r;
          const len = Math.hypot(dx, dy) || 1;
          const edge = r - len;
          const bend = edge < 0 || edge > rim ? 0 : (1 - edge / rim) ** 2;
          const i = (y * w + x) * 4;
          map.data[i] = 128 - (dx / len) * bend * 127;
          map.data[i + 1] = 128 - (dy / len) * bend * 127;
          map.data[i + 2] = 128;
          map.data[i + 3] = 255;
        }
      }
      g.putImageData(map, 0, 0);
      holder.innerHTML = `<svg><filter id="${id}" x="0" y="0" width="${w}" height="${h}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB"><feImage href="${canvas.toDataURL()}" x="0" y="0" width="${w}" height="${h}" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="58" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`;
      el.style.backdropFilter = `url(#${id}) blur(2px) saturate(165%)`;
    };

    const ro = new ResizeObserver(draw);
    ro.observe(el);
    return () => {
      ro.disconnect();
      holder.remove();
      el.style.backdropFilter = "";
    };
  }, [ref, id]);
}
