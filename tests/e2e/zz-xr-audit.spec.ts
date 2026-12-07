import { test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

// Temporary audit: what each 3D page does in a real Chrome.
const DIR = "test-results/xr-audit";
test.setTimeout(300_000);
test.use({ viewport: { width: 1366, height: 820 } });

const AT = "lat=-1.319700&lng=36.707600";

type Report = Record<string, unknown>;

async function probe(page: Page): Promise<Report> {
  return page.evaluate(async () => {
    const canvases = [...document.querySelectorAll("canvas")].map((c) => ({
      w: c.width,
      h: c.height,
    }));
    let gl = "none";
    try {
      const c = document.createElement("canvas");
      const g = c.getContext("webgl2") as WebGL2RenderingContext | null;
      const ext = g?.getExtension("WEBGL_debug_renderer_info");
      gl = g ? String(ext ? g.getParameter(ext.UNMASKED_RENDERER_WEBGL) : "webgl2") : "no webgl2";
    } catch {
      gl = "error";
    }
    const xr = (navigator as unknown as { xr?: { isSessionSupported: (m: string) => Promise<boolean> } }).xr;
    const vr = xr ? await xr.isSessionSupported("immersive-vr").catch(() => "error") : "no navigator.xr";
    const ar = xr ? await xr.isSessionSupported("immersive-ar").catch(() => "error") : "no navigator.xr";
    // Frames drawn in 4 seconds.
    const frames = await new Promise<number>((res) => {
      let n = 0;
      const t0 = performance.now();
      const tick = () => {
        n++;
        if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
        else res(n);
      };
      requestAnimationFrame(tick);
    });
    const buttons = [...document.querySelectorAll("button, a")]
      .map((b) => (b.textContent || b.getAttribute("aria-label") || "").trim())
      .filter((t) => /\b(AR|VR|XR|Quick Look|Walk|Film|tour|immersive|headset|Scene Viewer|picture|GLB|USDZ)\b/i.test(t))
      .slice(0, 40);
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return {
      canvases,
      webglRenderer: gl,
      xrVr: vr,
      xrAr: ar,
      fps: Math.round(frames / 4),
      xrButtons: [...new Set(buttons)],
      heapMB: mem ? Math.round(mem.usedJSHeapSize / 1e6) : null,
      title: document.title,
    };
  });
}

async function run(page: Page, name: string, url: string, wait: number, extra?: (p: Page, r: Report) => Promise<void>) {
  await mkdir(DIR, { recursive: true });
  const errors: string[] = [];
  const failed: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`.slice(0, 300)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text().slice(0, 300));
  });
  page.on("response", (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.url().slice(0, 160)}`);
  });
  page.on("requestfailed", (r) => failed.push(`failed ${r.url().slice(0, 160)} ${r.failure()?.errorText ?? ""}`));
  const t0 = Date.now();
  await page.goto(url, { timeout: 120_000 }).catch((e) => errors.push(`goto: ${String(e).slice(0, 200)}`));
  await page.waitForLoadState("networkidle", { timeout: 45_000 }).catch(() => {});
  await page.waitForTimeout(wait);
  const r: Report = { url, loadSeconds: Math.round((Date.now() - t0) / 1000) };
  Object.assign(r, await probe(page).catch((e) => ({ probeError: String(e) })));
  await page.screenshot({ path: `${DIR}/${name}.png` }).catch(() => {});
  if (extra) await extra(page, r).catch((e) => (r.extraError = String(e).slice(0, 300)));
  r.errors = [...new Set(errors)].slice(0, 25);
  r.failedRequests = [...new Set(failed)].slice(0, 25);
  await writeFile(`${DIR}/${name}.json`, JSON.stringify(r, null, 1));
}

async function clickText(page: Page, re: RegExp) {
  const b = page.getByRole("button", { name: re }).first();
  if (!(await b.count())) return false;
  await b.click({ timeout: 10_000 });
  return true;
}

test("audit site viewer (house on the plot)", async ({ page }) => {
  await run(page, "site-viewer", `/model-lab?type=4br_masonry_stone&${AT}&area=1012`, 45_000, async (p, r) => {
    r.walkClicked = await clickText(p, /walk around/i);
    await p.waitForTimeout(6000);
    await p.keyboard.press("ArrowUp").catch(() => {});
    await p.waitForTimeout(3000);
    await p.screenshot({ path: `${DIR}/site-viewer-walk.png` });
    r.walkFps = (await probe(p)).fps;
    await clickText(p, /exit walk/i);
    r.filmClicked = await clickText(p, /film tour/i);
    await p.waitForTimeout(9000);
    await p.screenshot({ path: `${DIR}/site-viewer-film.png` });
    r.filmFps = (await probe(p)).fps;
    await clickText(p, /stop the film/i);
    r.arPrepClicked = await clickText(p, /prepare ar/i);
    await p.waitForTimeout(20_000);
    r.quickLookLink = await p.getByTestId("site-quicklook").count();
    r.vrButton = await p.getByRole("button", { name: /enter vr/i }).first().isEnabled().catch(() => "absent");
    r.text = (await p.locator("body").innerText()).match(/.{0,80}(VR|Quick Look|AR)[^\n]{0,120}/g)?.slice(0, 12);
  });
});

test("audit model lab gallery", async ({ page }) => {
  await run(page, "model-lab", "/model-lab", 40_000, async (p, r) => {
    r.text = (await p.locator("body").innerText()).match(/.{0,60}(AR|VR|Quick Look|Scene Viewer|unavailable)[^\n]{0,140}/g)?.slice(0, 15);
  });
});

test("audit plot planner", async ({ page }) => {
  await run(page, "plot-planner", `/plot-planner?${AT}&typology=4br&structure=masonry_stone&plot=50x100`, 40_000);
});

test("audit design studio", async ({ page }) => {
  await run(page, "design-studio", "/design-studio?lat=-1.286389&lng=36.817223&label=Nairobi", 30_000, async (p, r) => {
    r.text = (await p.locator("body").innerText()).match(/.{0,60}(AR|VR|walk|GLB)[^\n]{0,140}/g)?.slice(0, 10);
  });
});

test("audit spatial studio", async ({ page }) => {
  await run(page, "spatial", "/spatial", 30_000, async (p, r) => {
    r.text = (await p.locator("body").innerText()).match(/.{0,60}(AR|VR|XR|headset|device)[^\n]{0,140}/g)?.slice(0, 15);
  });
});

test("audit home globe", async ({ page }) => {
  await run(page, "home-globe", "/", 25_000);
});

test("audit phone size site viewer", async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  });
  const page = await ctx.newPage();
  await run(page, "site-viewer-phone", `/model-lab?type=4br_masonry_stone&${AT}&area=1012`, 45_000, async (p, r) => {
    r.text = (await p.locator("body").innerText()).match(/.{0,60}(AR|VR|Scene Viewer|Quick Look)[^\n]{0,140}/g)?.slice(0, 12);
  });
  await ctx.close();
});
