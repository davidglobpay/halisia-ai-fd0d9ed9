import { gzipSync } from "node:zlib";
import { expect, test } from "@playwright/test";

/**
 * What a first visit to the home page downloads before anyone touches it.
 *
 * The CI server sends files uncompressed; the published site compresses text.
 * Sizes here are gzipped so they stand for what a real phone downloads.
 */
const KB = 1024;

test("home page first load stays light", async ({ page }) => {
  const files: Array<{ name: string; type: string; raw: number; sent: number }> = [];
  const withBorders: string[] = [];
  const pending: Array<Promise<void>> = [];
  page.on("response", (res) => {
    const url = new URL(res.url());
    if (url.host !== new URL(page.url() === "about:blank" ? res.url() : page.url()).host) return;
    const type = res.request().resourceType();
    if (!["document", "script", "stylesheet", "image"].includes(type)) return;
    pending.push(
      res
        .body()
        .then((body) => {
          // Two points on Nairobi's border: the bundler can move data between
          // files, so look inside them instead of trusting their names.
          if (type === "script" && body.includes("36.9415") && body.includes("37.0611"))
            withBorders.push(url.pathname);
          files.push({
            name: url.pathname.split("/").pop() || "/",
            type,
            raw: body.length,
            sent: type === "image" ? body.length : gzipSync(body).length,
          });
        })
        .catch(() => undefined),
    );
  });
  await page.goto("/", { waitUntil: "load" });
  await page.waitForTimeout(2_000);
  await Promise.all(pending);

  const total = (type: string) =>
    files.filter((f) => f.type === type).reduce((sum, f) => sum + f.sent, 0) / KB;
  const line = ["document", "script", "stylesheet", "image"]
    .map((t) => `${t} ${total(t).toFixed(0)} KB`)
    .join(", ");
  console.log(`[weight] home (gzipped): ${line}`);
  for (const f of [...files].sort((a, b) => b.sent - a.sent).slice(0, 22))
    console.log(`[weight]   ${(f.sent / KB).toFixed(1)} KB (${(f.raw / KB).toFixed(0)}) ${f.name}`);

  expect(total("script")).toBeGreaterThan(0);
  // These belong to things a visitor asks for later, never to the first load.
  const names = files.map((f) => f.name).join(" ");
  expect(names).not.toMatch(/jspdf|ask-sheet/);
  expect(withBorders, "county borders in the first load").toEqual([]);
});

test("the headline is readable before any script runs", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  const headline = page.getByRole("heading", { level: 1 });
  await expect(headline).toBeVisible();
  await expect
    .poll(() =>
      headline.evaluate((el) => {
        let shown = 1;
        for (let n: Element | null = el; n; n = n.parentElement)
          shown *= Number(getComputedStyle(n).opacity);
        return shown;
      }),
    )
    .toBeGreaterThan(0.99);
  await context.close();
});
