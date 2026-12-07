import { expect, test } from "./support/ui-failure-check";

// The header differs by viewport: below 640 px it shows only the logo and "New Plan".

test.describe("header navigation", () => {
  test("desktop header links reach every top-level page", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "chromium", "desktop header only");
    await page.goto("/plans/1");
    await expect(page.getByRole("heading", { name: "Q2 Engineering Offsite" })).toBeVisible();

    await page.getByRole("link", { name: "Overview", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: "Pick the best meeting point after the data speaks." }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Plans", exact: true }).click();
    await expect(page).toHaveURL(/\/plans$/);
    await expect(page.getByRole("heading", { name: "Your plans" })).toBeVisible();

    await page.getByRole("link", { name: "New Plan", exact: true }).click();
    await expect(page).toHaveURL(/\/plans\/new$/);
    await expect(page.getByRole("heading", { name: "Plan basics & guardrails" })).toBeVisible();

    await page.getByRole("link", { name: "TravelSync" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("phone header shows only the logo and New Plan", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "phone header only");
    await page.goto("/plans");
    await expect(page.getByRole("heading", { name: "Your plans" })).toBeVisible();

    // Finding: there is no phone menu, so "Overview" and "Plans" cannot be reached from the header.
    await expect(page.getByRole("link", { name: "Overview", exact: true })).toBeHidden();
    await expect(page.getByRole("link", { name: "Plans", exact: true })).toBeHidden();

    await page.getByRole("link", { name: "New Plan", exact: true }).click();
    await expect(page).toHaveURL(/\/plans\/new$/);
    await expect(page.getByRole("heading", { name: "Plan basics & guardrails" })).toBeVisible();

    await page.getByRole("link", { name: "TravelSync" }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(
      page.getByRole("heading", { name: "Pick the best meeting point after the data speaks." }),
    ).toBeVisible();
  });
});
