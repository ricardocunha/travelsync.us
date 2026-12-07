import { expect, test, type Page } from "./support/ui-failure-check";

// Plan detail interactions on the seeded plan #1 (travelers Ana from BSB and John from JFK).

async function runSearch(page: Page) {
  await page.goto("/plans/1");
  await page.getByRole("button", { name: "Run destination search" }).click();
  await expect(page.getByText("Destination search completed.")).toBeVisible();
}

test.describe("plan detail", () => {
  test("Save basics renames the plan", async ({ page }) => {
    await page.goto("/plans/1");
    await expect(page.getByRole("heading", { name: "Q2 Engineering Offsite" })).toBeVisible();

    await page.getByLabel("Plan name").fill("Q2 Offsite Renamed");
    await page.getByRole("button", { name: "Save basics" }).click();

    await expect(page.getByText("Plan basics saved.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Q2 Offsite Renamed", level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save basics" })).toBeEnabled();
  });

  test("View route detail switches the detail panel to another destination", async ({ page }) => {
    await runSearch(page);

    // The ranked cards are in this order; each card has one route-detail button.
    await expect(page.getByRole("button", { name: /^(Compare|Remove) / })).toHaveText([
      "Compare Panama City",
      "Compare Madrid",
      "Compare Toronto",
    ]);
    const routeButtons = page.getByRole("button", { name: /^View(ing)? route detail$/ });
    await expect(routeButtons).toHaveCount(3);
    await expect(page.getByRole("heading", { name: "Madrid", exact: true })).toHaveCount(1);

    await routeButtons.nth(1).click();

    await expect(routeButtons.nth(1)).toHaveText("Viewing route detail");
    await expect(page.getByRole("button", { name: "Viewing route detail" })).toHaveCount(1);
    // Card heading plus detail-panel heading.
    await expect(page.getByRole("heading", { name: "Madrid", exact: true })).toHaveCount(2);
    await expect(page.getByText("BSB → MAD")).toBeVisible();
    await expect(page.getByText("JFK → MAD")).toBeVisible();
    await expect(page.getByText("Loading routes...", { exact: true })).toHaveCount(0);
  });

  test("comparison picks, removal and clearing", async ({ page }) => {
    await runSearch(page);
    const board = page.getByRole("heading", { name: "Side-by-side destination board" });
    const boardDestinations = page.getByRole("heading", { level: 4 });

    await page.getByRole("button", { name: "Compare Panama City" }).click();
    await expect(page.getByText("Comparison picks 1/3")).toBeVisible();
    await expect(board).toHaveCount(0);

    await page.getByRole("button", { name: "Compare Madrid" }).click();
    await page.getByRole("button", { name: "Compare Toronto" }).click();
    await expect(page.getByText("Comparison picks 3/3")).toBeVisible();
    await expect(board).toBeVisible();
    await expect(boardDestinations).toHaveText(["Panama City", "Madrid", "Toronto"]);

    await page.getByRole("button", { name: "Remove Madrid" }).click();
    await expect(page.getByText("Comparison picks 2/3")).toBeVisible();
    await expect(boardDestinations).toHaveText(["Panama City", "Toronto"]);

    await page.getByRole("button", { name: "Clear comparison" }).click();
    await expect(page.getByText("Comparison picks 0/3")).toBeVisible();
    await expect(board).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Clear comparison" })).toHaveCount(0);
  });
});
