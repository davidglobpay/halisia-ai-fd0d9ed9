import { test, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

// Temporary: screens of the real app for the marketing catalogue.
const DIR = "test-results/catalogue";
test.setTimeout(240_000);
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

async function settle(page: Page, ms: number) {
  await page.waitForLoadState("networkidle", { timeout: 30_000 }).catch(() => {});
  await page.waitForTimeout(ms);
}
async function snap(page: Page, name: string, full = false) {
  await mkdir(DIR, { recursive: true });
  await page.screenshot({ path: `${DIR}/${name}.png`, fullPage: full }).catch(() => {});
}
async function scrollShots(page: Page, name: string, n: number) {
  for (let i = 0; i < n; i++) {
    await page.mouse.wheel(0, 820);
    await page.waitForTimeout(2500);
    await snap(page, `${name}-s${i + 1}`);
  }
}

const AT = "lat=-1.319700&lng=36.707600";
const PAGES: Array<[string, string, number, number]> = [
  ["home", "/", 10_000, 6],
  ["explore", "/explore?q=Karen%2C%20Nairobi", 30_000, 8],
  ["title-deed", "/title-deed", 6_000, 2],
  ["build-cost", "/build-cost", 8_000, 3],
  ["budget", "/budget", 10_000, 2],
  ["land-transfer", "/land-transfer", 6_000, 3],
  ["compare-locations", "/compare-locations", 10_000, 2],
  ["compare", "/compare", 10_000, 2],
  ["pricing", "/pricing", 6_000, 3],
  ["pulse", "/pulse", 10_000, 2],
  ["marketplace", "/marketplace", 10_000, 2],
  ["connections", "/connections", 10_000, 2],
  ["passport", `/passport?${AT}`, 25_000, 4],
  ["design-studio", "/design-studio?lat=-1.286389&lng=36.817223&label=Nairobi", 25_000, 3],
  ["model-lab", `/model-lab?type=4br_masonry_stone&${AT}`, 45_000, 2],
  ["model-lab-container", `/model-lab?type=3br_container_40ft&${AT}`, 45_000, 1],
  ["plot-planner", `/plot-planner?${AT}&typology=4br&structure=masonry_stone&plot=50x100`, 40_000, 2],
  ["spatial", "/spatial", 25_000, 2],
  ["auth", "/auth", 5_000, 0],
];

for (const [name, url, wait, scrolls] of PAGES) {
  test(`catalogue ${name}`, async ({ page }) => {
    await page.goto(url, { timeout: 90_000 }).catch(() => {});
    await settle(page, wait);
    await snap(page, name);
    await snap(page, `${name}-full`, true);
    await scrollShots(page, name, scrolls);
  });
}

test("catalogue plot planner extras", async ({ page }) => {
  await page.goto(`/plot-planner?${AT}&typology=4br&structure=masonry_stone&plot=50x100`, {
    timeout: 90_000,
  });
  await settle(page, 40_000);
  const dock = page.getByTestId("pp-dock");
  const click = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
      await page.waitForTimeout(6000);
    } catch {
      /* best effort */
    }
  };
  await click(() => dock.getByRole("button", { name: "Map layers", exact: true }).click());
  await click(() => page.getByTestId("pp-dock-layer-style-model").click());
  await page.keyboard.press("Escape");
  await page.waitForTimeout(8000);
  await snap(page, "plot-planner-model");
  await click(() => dock.getByRole("button", { name: "Eye level from the road", exact: true }).click());
  await page.waitForTimeout(8000);
  await snap(page, "plot-planner-eye");
  await click(() => dock.getByRole("button", { name: "Back to the plot", exact: true }).click());
  await click(() => dock.getByRole("button", { name: "Tape measure", exact: true }).click());
  const c = page.getByTestId("plot-viewer-canvas");
  const box = await c.boundingBox().catch(() => null);
  if (box) {
    await page.mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.62);
    await page.waitForTimeout(1500);
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.5);
    await page.waitForTimeout(5000);
  }
  await snap(page, "plot-planner-measure");
});
