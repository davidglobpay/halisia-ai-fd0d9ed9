// Phone-size screenshots of the live HALISIA app, after the page settles.
import { chromium } from "playwright";
import fs from "fs";
const routes = fs.readFileSync("tests/capture/mobile-routes.txt", "utf8").trim().split("\n").map(l => l.trim().split(/\s+/));
const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2, reducedMotion: "reduce", isMobile: true, hasTouch: true });
for (const [name, route] of routes) {
  const page = await ctx.newPage();
  try {
    await page.goto("https://halisia-ai.lovable.app" + route, { waitUntil: "networkidle", timeout: 60000 });
  } catch (e) { console.log(name, "goto", e.message.slice(0, 80)); }
  await page.waitForTimeout(4000);
  for (const label of ["Don't show again", "Don’t show again"]) {
    await page.getByText(label, { exact: true }).first().click({ timeout: 3000 }).catch(() => {});
  }
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(3000);
  await page.screenshot({ path: `out/screens/${name}.png`, fullPage: true, animations: "disabled" });
  console.log(name, "ok");
  await page.close();
}
await browser.close();
