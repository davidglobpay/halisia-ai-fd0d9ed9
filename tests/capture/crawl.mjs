// Read-only crawl: opens each page, waits, records errors and takes a screenshot.
// It never clicks, types or submits anything.
import { chromium, devices } from "playwright";
import fs from "node:fs";
const base = process.env.BASE ?? "https://halisia-ai.lovable.app";
const out = process.env.OUT ?? "/tmp/crawl";
fs.mkdirSync(`${out}/shots`, { recursive: true });
const routes = [
  "/", "/explore", "/marketplace", "/marketplace/d299c668-f558-4c4a-8952-723c08be8ea8", "/title-deed", "/land-transfer",
  "/compare", "/compare-locations", "/connections", "/passport?lat=-1.2864&lng=36.8172", "/report?lat=-1.2864&lng=36.8172",
  "/budget", "/build-cost", "/plot-planner", "/design-studio", "/model-lab", "/spatial", "/pulse",
  "/pulse/467b79ce-2e10-4e56-b939-b096682c84b0", "/county/47", "/county/1", "/pricing", "/privacy", "/auth",
  "/system-status", "/dashboard", "/projects", "/saved", "/reports", "/financing",
  "/pros", "/scout", "/sell/new", "/account", "/this-page-does-not-exist",
];
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const results = [];
const ignore = /google-analytics|googletagmanager|doubleclick|clarity|hotjar|sentry|favicon|\.map$/;
for (const [label, opts] of [["desktop", { viewport: { width: 1366, height: 900 } }], ["mobile", { ...devices["Pixel 5"] }]]) {
  const ctx = await browser.newContext({ ...opts });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("halisia:navguide:v1:seen", "1");
      for (const id of ["plot-planner", "site-viewer", "terrain-3d", "globe"]) localStorage.setItem(`halisia:viewer-guide:${id}:seen`, "1");
    } catch {}
  });
  for (const r of routes) {
    const page = await ctx.newPage();
    const rec = { view: label, route: r, console: [], pageErrors: [], badResponses: [], failed: [] };
    page.on("console", (m) => { if (m.type() === "error") rec.console.push(m.text().slice(0, 300)); });
    page.on("pageerror", (e) => rec.pageErrors.push(String(e.message).slice(0, 300)));
    page.on("response", (res) => { if (res.status() >= 400 && !ignore.test(res.url())) rec.badResponses.push(`${res.status()} ${res.url().slice(0, 180)}`); });
    page.on("requestfailed", (q) => { if (!ignore.test(q.url())) rec.failed.push(`${q.failure()?.errorText} ${q.url().slice(0, 180)}`); });
    const t0 = Date.now();
    try {
      const resp = await page.goto(base + r, { waitUntil: "domcontentloaded", timeout: 60000 });
      rec.status = resp?.status();
      await page.waitForLoadState("networkidle", { timeout: 25000 }).catch(() => {});
      await page.waitForTimeout(3000);
      rec.loadMs = Date.now() - t0;
      rec.finalUrl = page.url().replace(base, "");
      rec.title = await page.title();
      const text = await page.locator("body").innerText().catch(() => "");
      rec.flags = [];
      for (const re of [/something went wrong/i, /\bNaN\b/, /\bundefined\b/, /\[object Object\]/, /application error/i, /failed to (load|fetch)/i, /not found/i, /error loading/i, /unexpected error/i]) {
        const m = text.match(re); if (m) rec.flags.push(text.slice(Math.max(0, m.index - 60), m.index + 80).replace(/\s+/g, " "));
      }
      rec.overflowX = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      rec.h1 = await page.locator("h1").first().innerText({ timeout: 2000 }).catch(() => null);
      await page.screenshot({ path: `${out}/shots/${label}${r.split("?")[0].replace(/[^a-z0-9]+/gi, "_")}.jpg`, type: "jpeg", quality: 55 });
    } catch (e) {
      rec.error = String(e.message).split("\n")[0];
    }
    results.push(rec);
    fs.writeFileSync(`${out}/crawl.json`, JSON.stringify(results, null, 1));
    await page.close();
  }
  await ctx.close();
}
await browser.close();
