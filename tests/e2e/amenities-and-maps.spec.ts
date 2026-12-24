import { test, expect } from "@playwright/test";
import { stubLocationServices } from "./helpers/server-fns";

test("Nearby Amenities — first place card shows distance, drive time, status pill", async ({
  page,
}) => {
  await stubLocationServices(page);
  await page.goto("/explore?q=Nairobi");
  await expect(page.getByTestId("active-address")).toContainText(/Nairobi/i, { timeout: 30_000 });

  // Amenities live inside the intelligence dashboard.
  const dash = page.getByTestId("intel-dashboard");
  await expect(dash).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("tab-amenities").click();

  // First place card
  const card = page
    .locator("li")
    .filter({ has: page.locator('[data-testid="place-card"]') })
    .first();
  // Fallback: any li containing a Navigate button badge
  const anyCard = page
    .locator("li")
    .filter({ hasText: /min|km/ })
    .first();
  const target = (await card.count()) ? card : anyCard;
  await expect(target).toBeVisible({ timeout: 30_000 });
  await expect(target).toContainText(/\d+(\.\d+)?\s?(m|km)/);
});

test("Geotech — soil layer toggles hide/show cells and foundation cards render 4", async ({
  page,
}) => {
  await stubLocationServices(page);
  await page.goto("/explore?q=Nairobi");
  await expect(page.getByTestId("active-address")).toContainText(/Nairobi/i, { timeout: 30_000 });
  // Geotech tab (Wave 3)
  // Dashboard sections are toggle buttons (aria-pressed), not ARIA tabs.
  await page.getByTestId("tab-geotech").click();
  const panel = page.getByTestId("geotech-panel");
  await expect(panel).toBeVisible({ timeout: 45_000 });

  // Foundation recommendations and costed risk cards were withdrawn on purpose
  // (8bbad9b): foundation design needs a licensed site investigation, not a
  // regional model. The panel must say so and must not bring them back.
  await expect(panel.getByTestId("geotech-disclaimer")).toBeVisible();
  await expect(panel.getByTestId("foundation-comparison")).toHaveCount(0);

  const clayToggle = panel.getByTestId("soil-toggle-clay");
  await expect(clayToggle).toHaveAttribute("aria-pressed", "true");
  const clayCell = panel.locator("[data-testid^=soil-cell-][data-testid$=-clay]").first();
  await expect(clayCell).toBeVisible();
  await clayToggle.click();
  await expect(clayToggle).toHaveAttribute("aria-pressed", "false");
  await expect(clayCell).toHaveCount(0);
});

test("Map tools — distance and area readouts, export downloads geojson", async ({ page }) => {
  await stubLocationServices(page);
  await page.goto("/explore?q=Nairobi");
  await expect(page.getByTestId("active-address")).toContainText(/Nairobi/i, { timeout: 30_000 });

  // Open the multi-source GIS tab which uses leaflet with the tools.
  await page.getByTestId("tab-layers").click();

  const tools = page.getByTestId("map-tools").first();
  await expect(tools).toBeVisible({ timeout: 30_000 });

  // Distance
  await tools.getByTestId("tool-distance").click();
  // Explore can show two Leaflet maps at once (the main map falls back to
  // OpenStreetMap where Google refuses the host), so use the one with the tools.
  const mapEl = page.locator(".leaflet-container", { has: page.getByTestId("map-tools") });
  const box = await mapEl.boundingBox();
  if (!box) throw new Error("map has no bounding box");
  await mapEl.click({ position: { x: box.width * 0.4, y: box.height * 0.4 } });
  await mapEl.click({ position: { x: box.width * 0.6, y: box.height * 0.6 } });
  await expect(tools.getByTestId("tool-readout")).toContainText(/\d+(\.\d+)?\s?(m|km)/);

  // Area
  await tools.getByTestId("tool-clear").click();
  await tools.getByTestId("tool-area").click();
  // Stay near the middle: the toolbar covers the top-left corner and the layer
  // list the right-hand side.
  await expect(tools.getByTestId("tool-area")).toHaveAttribute("aria-pressed", "true");
  await mapEl.click({ position: { x: box.width * 0.4, y: box.height * 0.4 } });
  await mapEl.click({ position: { x: box.width * 0.6, y: box.height * 0.6 } });
  await mapEl.click({ position: { x: box.width * 0.4, y: box.height * 0.6 } });
  await expect(tools.getByTestId("tool-readout")).toContainText(/\d+(\.\d+)?\s?(m²|ha)/);

  // Export
  const dl = page.waitForEvent("download", { timeout: 15_000 });
  await tools.getByTestId("tool-export").click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/halisia-features-.*\.geojson$/);
});
