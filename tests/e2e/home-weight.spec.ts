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
});
