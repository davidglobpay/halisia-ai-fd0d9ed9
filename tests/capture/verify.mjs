// Read-only checks of the fixes against a local production build.
import { chromium, devices } from "playwright";
import fs from "node:fs";
const base = process.env.BASE ?? "http://localhost:3000";
const out = process.env.OUT ?? "/tmp/verify";
fs.mkdirSync(out, { recursive: true });
const log = [];
const save = () => fs.writeFileSync(`${out}/verify.txt`, log.join("\n"));
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
async function withPage(name, fn, opts = { viewport: { width: 1366, height: 900 } }) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => { try { localStorage.setItem("halisia:navguide:v1:seen", "1"); } catch {} });
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e.message).slice(0, 200)));
  page.on("console", (m) => m.type() === "error" && errs.push("console: " + m.text().slice(0, 200)));
  try { await fn(page); } catch (e) { log.push(`${name}: FAIL ${String(e.message).split("\n")[0]}`); }
  log.push(`${name}: errors=${JSON.stringify([...new Set(errs)].slice(0, 6))}`);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 55 }).catch(() => {});
  save();
  await ctx.close();
}
for (const q of ["Kisumu", "Mombasa", "Westlands"]) {
  await withPage(`explore-${q}`, async (page) => {
    await page.goto(`${base}/explore?q=${q}`, { waitUntil: "domcontentloaded" });
    const el = page.getByTestId("active-address");
    await el.waitFor({ timeout: 30000 });
    await page.waitForFunction((q) => document.querySelector('[data-testid="active-address"]')?.textContent?.toLowerCase().includes(q.toLowerCase()), q, { timeout: 30000 }).catch(() => {});
    log.push(`explore-${q}: address="${(await el.innerText()).replace(/\s+/g, " ")}"`);
  });
}
await withPage("hero-search", async (page) => {
  await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
  const input = page.getByTestId("hero-map").locator("input").first();
  await input.waitFor({ timeout: 30000 });
  await input.fill("Nakuru");
  await input.press("Enter");
  await page.waitForTimeout(6000);
  log.push(`hero-search: ${(await page.getByTestId("hero-map").innerText()).replace(/\s+/g, " ").slice(0, 400)}`);
});
for (const r of ["/dashboard", "/projects", "/reports", "/account", "/scout", "/sell/new"]) {
  for (const [v, o] of [["d", { viewport: { width: 1366, height: 900 } }], ["m", { ...devices["Pixel 5"] }]]) {
    await withPage(`guard${r.replace(/\//g, "_")}-${v}`, async (page) => {
      await page.goto(`${base}${r}`, { waitUntil: "domcontentloaded" });
      await page.waitForURL(/\/auth/, { timeout: 20000 });
      await page.waitForTimeout(1500);
      log.push(`guard ${r} ${v}: url=${page.url().replace(base, "")}`);
    }, o);
  }
}
for (const r of ["/design-studio", "/passport", "/report"]) {
  await withPage(`clean${r.replace(/\//g, "_")}`, async (page) => {
    await page.goto(`${base}${r}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(4000);
    log.push(`clean ${r}: url=${page.url().replace(base, "")}`);
  });
}
await withPage("pricing", async (page) => {
  await page.goto(`${base}/pricing`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(5000);
  log.push(`pricing: ${(await page.locator("main").innerText()).includes("1,000") ? "base price shown" : "no 1,000 figure"}`);
});
for (const r of ["/budget", "/build-cost", "/plot-planner"]) {
  await withPage(`h1${r.replace(/\//g, "_")}`, async (page) => {
    await page.goto(`${base}${r}`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(3000);
    log.push(`h1 ${r}: ${await page.locator("h1").first().innerText().catch(() => "none")}`);
  });
}
await browser.close();
save();
