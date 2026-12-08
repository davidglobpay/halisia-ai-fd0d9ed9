import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

// Temporary audit of land context, the finishes studio and the path tracer.
const DIR = "test-results/quality-audit";
test.setTimeout(1_500_000);
test.use({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
const SITE = "/model-lab?type=4br_masonry_stone&lat=-1.319700&lng=36.707600&area=1012";

async function save(name: string, data: unknown) {
  await mkdir(DIR, { recursive: true });
  await writeFile(`${DIR}/${name}.json`, JSON.stringify(data, null, 1));
}

async function open(page: Page, errors: string[]) {
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`.slice(0, 300)));
  page.on("console", async (m) => {
    if (m.type() !== "error") return;
    const parts = await Promise.all(
      m.args().map((a) =>
        a
          .evaluate((v) => (v instanceof Error ? `${v.message}\n${v.stack}` : String(v)))
          .catch(() => ""),
      ),
    );
    errors.push((parts.join(" | ") || m.text()).slice(0, 2500));
  });
  await page.goto(SITE, { timeout: 120_000 });
  await expect(page.getByTestId("site-lighting")).toBeVisible({ timeout: 180_000 });
  await page.waitForTimeout(30_000);
}

test.skip("land context, relief and neighbour heights", async ({ page }) => {
  const errors: string[] = [];
  const r: Record<string, unknown> = {};
  await open(page, errors);
  const canvas = page.locator("canvas").first();
  await page.getByTestId("site-diagnostics").locator("summary").click().catch(() => {});
  r.context = await page.getByTestId("site-context").innerText().catch(() => "missing");
  r.neighbours = await page.getByTestId("site-neighbours").innerText().catch(() => "missing");
  await canvas.screenshot({ path: `${DIR}/ctx-01-true-scale.png` });
  await page.getByTestId("site-relief").selectOption("2").catch((e) => (r.reliefError = String(e)));
  await page.waitForTimeout(6000);
  await canvas.screenshot({ path: `${DIR}/ctx-02-relief-x2.png` });
  // Zoom out to see the surroundings.
  const box = await canvas.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    for (let i = 0; i < 6; i++) await page.mouse.wheel(0, 400);
  }
  await page.waitForTimeout(6000);
  await canvas.screenshot({ path: `${DIR}/ctx-03-zoomed-out-x2.png` });
  r.errors = [...new Set(errors)].slice(0, 20);
  await save("context", r);
});

test.skip("finishes studio", async ({ page }) => {
  const errors: string[] = [];
  const r: Record<string, unknown> = {};
  await open(page, errors);
  const studio = page.getByTestId("material-studio-canvas");
  await studio.scrollIntoViewIfNeeded();
  const shots: Array<[string, string, string]> = [
    ["marble", "lamp", "studio-01-marble-lamp"],
    ["stone", "golden", "studio-02-stone-golden"],
    ["mabati_maroon", "midday", "studio-03-mabati-midday"],
    ["laminate", "spot", "studio-04-laminate-spot"],
    ["clay_tiles", "golden", "studio-05-clay-golden"],
  ];
  for (const [finish, light, name] of shots) {
    await page.getByTestId("material-studio-finish").selectOption(finish);
    await page.getByTestId("material-studio-light").selectOption(light);
    await page.waitForTimeout(6000);
    await studio.screenshot({ path: `${DIR}/${name}.png` });
  }
  r.status = await page.getByTestId("material-studio").innerText().then((t) => t.slice(0, 400));
  r.errors = [...new Set(errors)].slice(0, 20);
  await save("studio", r);
});

test("photoreal path-traced picture", async ({ page }) => {
  const errors: string[] = [];
  const r: Record<string, unknown> = {};
  await open(page, errors);
  await page.locator('input[type="range"][min="6"]').fill("17");
  await page.waitForTimeout(4000);
  await page.locator("canvas").first().screenshot({ path: `${DIR}/pt-00-raster-before.png` });
  await page.getByTestId("site-photoreal-quality").selectOption("draft");
  const t0 = Date.now();
  await page.getByTestId("site-photoreal-render").click();
  // Wait for the render to finish (status message) up to 18 minutes.
  const panel = page.getByTestId("site-photoreal");
  const deadline = Date.now() + 18 * 60_000;
  let text = "";
  while (Date.now() < deadline) {
    text = await panel.innerText();
    if (/Saved the photoreal|could not finish|cancelled/.test(text)) break;
    await page.waitForTimeout(10_000);
    r.lastProgress = text.match(/(Preparing[^\n]*|Tracing[^\n]*)/)?.[0] ?? null;
  }
  r.seconds = Math.round((Date.now() - t0) / 1000);
  r.result = text.match(/(Saved the photoreal[^\n]*|The photoreal render could not finish[^\n]*|Render cancelled\.)/)?.[0] ?? text.slice(0, 300);
  const ready = page.getByTestId("file-ready-save");
  if (await ready.count()) {
    const [d] = await Promise.all([page.waitForEvent("download", { timeout: 60_000 }), ready.click()]);
    const f = `${DIR}/pt-01-${d.suggestedFilename()}`;
    await d.saveAs(f);
    r.file = d.suggestedFilename();
  }
  r.errors = [...new Set(errors)].slice(0, 20);
  await save("photoreal", r);
});
