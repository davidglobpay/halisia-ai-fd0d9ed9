import { chromium } from "playwright";
const base = "http://localhost:3000";
const out = "/tmp/out2";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const log = [];
const fs = await import("node:fs");
setInterval(() => fs.writeFileSync(`${out}/log.txt`, log.join("\n")), 2000).unref();
process.on("exit", () => fs.writeFileSync(`${out}/log.txt`, log.join("\n")));
async function shoot(name, url, vp, after) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("halisia:navguide:v1:seen", "1");
      for (const k of Object.keys(localStorage)) if (k.includes("guide")) localStorage.setItem(k, "1");
    } catch {}
  });
  const page = await ctx.newPage();
  page.on("response", (r) => r.status() >= 400 && log.push(`${name} http ${r.status()} ${r.url().slice(0, 160)}`));
  page.on("response", (r) => r.url().includes("_serverFn") && log.push(`${name} serverfn ${r.status()} ${r.url().slice(-80)}`));
  page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && log.push(`${name} ${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => log.push(`${name} pageerror: ${e.message}`));
  await page.goto(base + url, { waitUntil: "domcontentloaded", timeout: 90000 });
  if (!url.includes("photoreal")) try { await page.waitForSelector("[data-testid=neighbourhood-open-viewer] canvas", { timeout: 90000 }); } catch (e) { log.push(`${name}: no canvas ${e.message}`); }
  await page.waitForTimeout(12000);
  try { if (after) await after(page); } catch (e) { log.push(`${name} after failed: ${e.message.split("\n")[0]}`); }
  log.push(`${name} main: ${(await page.locator("main").innerText().catch(() => "")).slice(0, 1500).replace(/\n/g, " | ")}`);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
  const text = await page.locator("aside").first().innerText().catch(() => "");
  log.push(`${name} aside: ${text.replace(/\n/g, " | ")}`);
  await ctx.close();
}
const u = "/neighbourhood-3d?lat=-1.2864&lng=36.8172&r=500";
await shoot("desk-orbit", u, { width: 1440, height: 1000 }, async (p) => {
  await p.locator("[data-testid=neighbourhood-open-viewer]").scrollIntoViewIfNeeded();
});
await shoot("desk-walk", u, { width: 1440, height: 1000 }, async (p) => {
  await p.getByRole("button", { name: "Walk the streets" }).click();
  await p.keyboard.down("w"); await p.waitForTimeout(2500); await p.keyboard.up("w");
  await p.locator("[data-testid=neighbourhood-open-viewer]").scrollIntoViewIfNeeded();
});
await shoot("mobile-westlands", "/neighbourhood-3d?lat=-1.2676&lng=36.8108&r=250", { width: 412, height: 915 }, async (p) => {
  await p.locator("[data-testid=neighbourhood-open-viewer] canvas").scrollIntoViewIfNeeded();
});
await shoot("desk-800", "/neighbourhood-3d?lat=-1.2864&lng=36.8172&r=800", { width: 1440, height: 1000 }, async (p) => {
  await p.locator("[data-testid=neighbourhood-open-viewer]").scrollIntoViewIfNeeded();
});
await shoot("photoreal-off", "/neighbourhood-3d?lat=-1.2864&lng=36.8172&view=photoreal", { width: 1200, height: 900 });
// GLB export
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(() => {
    try {
      localStorage.setItem("halisia:navguide:v1:seen", "1");
    } catch {}
  });
  const page = await ctx.newPage();
  await page.goto(base + "/neighbourhood-3d?lat=-0.0917&lng=34.768&r=250", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("[data-testid=neighbourhood-open-viewer] canvas", { timeout: 90000 });
  await page.waitForTimeout(8000);
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.getByRole("button", { name: /Download 3D file/ }).click()]);
  await dl.saveAs(`${out}/kisumu.glb`);
  log.push(`glb saved: ${dl.suggestedFilename()}`);
  await ctx.close();
} catch (e) { log.push(`glb failed: ${e.message.split("\n")[0]}`); }
await browser.close();

