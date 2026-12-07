import { expect, test } from "./support/ui-failure-check";

// Every route of the web app, opened directly, in the frontend's in-browser data mode.

test.describe("routes", () => {
  test("overview page links to the wizard and the plans list", async ({ page }) => {
    await page.goto("/");
    await expect(
      page.getByRole("heading", { name: "Pick the best meeting point after the data speaks." }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Start a plan" }).click();
    await expect(page).toHaveURL(/\/plans\/new$/);
    await expect(page.getByRole("heading", { name: "Plan basics & guardrails" })).toBeVisible();

    await page.goto("/");
    await page.getByRole("link", { name: "Review plans" }).click();
    await expect(page).toHaveURL(/\/plans$/);
    await expect(page.getByRole("heading", { name: "Your plans" })).toBeVisible();
  });

  test("plans list shows the seeded plan and links to it and to the wizard", async ({ page }) => {
    await page.goto("/plans");

    await expect(page.getByRole("heading", { name: "Your plans" })).toBeVisible();
    await expect(page.getByText("Source: Mock")).toBeVisible();
    const planCard = page.getByRole("link", { name: /Q2 Engineering Offsite/ });
    await expect(planCard).toBeVisible();
    await expect(page.getByText("Loading plans...", { exact: true })).toHaveCount(0);
    await expect(planCard.getByText("Plan #1", { exact: true })).toBeVisible();
    await expect(planCard.getByText("draft", { exact: true })).toBeVisible();

    await planCard.click();
    await expect(page).toHaveURL(/\/plans\/1$/);
    await expect(page.getByRole("heading", { name: "Q2 Engineering Offsite" })).toBeVisible();

    await page.goto("/plans");
    await page.getByRole("link", { name: "Create new plan" }).click();
    await expect(page).toHaveURL(/\/plans\/new$/);
  });

  test("wizard opens on step 1 with its defaults", async ({ page }) => {
    await page.goto("/plans/new");

    await expect(page.getByRole("heading", { name: "Plan basics & guardrails" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Back" })).toBeDisabled();
    await expect(page.getByLabel("Event timezone")).toHaveValue("America/Panama");
    await expect(page.getByLabel("Currency")).toHaveValue("USD");
  });

  test("an unknown path shows the 404 page", async ({ page, uiFailures }) => {
    uiFailures.allowNotFoundScreen();
    await page.goto("/no-such-page");

    await expect(page.getByText("404", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();
  });

  test("a non-numeric plan id shows an invalid-id message, not the 404 page", async ({ page }) => {
    await page.goto("/plans/abc");

    await expect(page.getByText("Invalid plan id.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  });

  test("plan detail shows the seeded plan and its travelers", async ({ page }) => {
    await page.goto("/plans/1");

    await expect(page.getByRole("heading", { name: "Q2 Engineering Offsite" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Departure map" })).toBeVisible();
    await expect(page.getByText("Ana", { exact: true })).toBeVisible();
    await expect(page.getByText("John", { exact: true })).toBeVisible();
    await expect(page.getByText("No scored destinations yet.")).toBeVisible();
  });

  test("an unknown plan id shows a load error, not the 404 page", async ({ page }) => {
    await page.goto("/plans/999");

    await expect(page.getByText("This plan could not be loaded.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Page not found" })).toHaveCount(0);
  });
});
