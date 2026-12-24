import { expect, test } from "@playwright/test";

/** What a visitor without parcel access sees: a reason, never a blank studio. */
test("signed-out visitors are told why no parcel records are listed", async ({ page }) => {
  await page.route("**/rest/v1/parcels?*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: "[]",
    }),
  );
  await page.goto("/spatial");
  const empty = page.getByTestId("spatial-no-parcels");
  await expect(empty).toBeVisible({ timeout: 20_000 });
  await expect(empty).toContainText(/owner, administrators and verified surveyors/i);
  await expect(empty.getByRole("link", { name: /sign in/i })).toBeVisible();
  await expect(page.getByTestId("spatial-parcel-list")).toHaveCount(0);
});
