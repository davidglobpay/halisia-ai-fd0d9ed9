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
for (const wait of [0, 6000]) {
  await withPage(`cta-${wait}`, async (page) => {
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(wait);
    const y0 = await page.evaluate(() => window.scrollY);
    await page.getByTestId("launch-cta").click();
    await page.waitForTimeout(2500);
    const inView = await page.getByTestId("hero-map").evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top < window.innerHeight && r.bottom > 0;
    });
    log.push(`cta wait=${wait}: url=${page.url().replace(base, "")} scrollY ${y0} -> ${await page.evaluate(() => window.scrollY)} heroInView=${inView}`);
  });
}
await browser.close();
save();
