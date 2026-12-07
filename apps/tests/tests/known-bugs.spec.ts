import { expect, expectNoUiFailures, test, waitForOutcome } from "./support/ui-failure-check";

/*
 * Expected-fail tests: one per known UI bug. Each test reaches the faulty input
 * with normal assertions, then calls test.fail() inside the body and asserts the
 * correct behaviour. While the bug exists the test fails and the suite stays green;
 * once the bug is fixed the test passes, Playwright reports it as unexpected, and
 * test.fail() should be removed.
 */

test.describe("known UI bugs (expected to fail)", () => {
  // Bug: plan detail takes the event timezone as free text (PlanDetailPage.tsx:446-452).
  // After saving, the header formats dates with it (PlanDetailPage.tsx:402 through
  // format.ts:4-8), Intl throws "Invalid time zone", and with no error boundary
  // the page goes blank.
  test("saving an invalid event timezone keeps the plan page usable", async ({ page }) => {
    await page.goto("/plans/1");
    const heading = page.getByRole("heading", { name: "Q2 Engineering Offsite" });
    await expect(heading).toBeVisible();
    await page.getByLabel("Event timezone").fill("Not/AZone");
    await expect(page.getByLabel("Event timezone")).toHaveValue("Not/AZone");
    const save = page.getByRole("button", { name: "Save basics" });
    await expect(save).toBeEnabled();

    test.fail();
    await save.click();
    // Waits up to STUCK_LIMIT_MS for "Saving..." to go. A fix may save the value or reject it.
    await expectNoUiFailures(page);
    await expect(heading).toBeVisible();
  });

  // Bug: the wizard's currency field only has maxLength (NewPlanPage.tsx:281), so
  // "US" is accepted. The new plan's detail page formats the budget with it,
  // Intl throws "Invalid currency code" (format.ts:16-20), and the page goes blank.
  test("a two-letter currency does not break the new plan's page", async ({ page }) => {
    await page.goto("/plans/new");
    await page.getByLabel("Plan name").fill("Currency Probe");
    await page.getByLabel("Currency").fill("US");
    await expect(page.getByLabel("Currency")).toHaveValue("US");
    await page.getByRole("button", { name: "4", exact: true }).click();
    const create = page.getByRole("button", { name: "Create Plan" });
    await expect(create).toBeEnabled();

    test.fail();
    await create.click();
    const heading = page.getByRole("heading", { name: "Currency Probe" });
    await waitForOutcome(page, heading);
    await expectNoUiFailures(page);
    await expect(heading).toBeVisible();
  });

  // Bug: with "Event start" cleared, handleSave calls toISOString() on an invalid
  // date outside its try block (NewPlanPage.tsx:109-129). It throws "Invalid time
  // value" after setSaving(true), so the button stays on "Creating...".
  // The same fault is in PlanDetailPage.tsx:213-235 ("Saving..."); it has no test of its own.
  test("a cleared event start does not leave Create Plan stuck", async ({ page }) => {
    await page.goto("/plans/new");
    await page.getByLabel("Plan name").fill("Cleared Date Probe");
    await page.getByLabel("Event start").fill("");
    await expect(page.getByLabel("Event start")).toHaveValue("");
    await page.getByRole("button", { name: "4", exact: true }).click();
    const create = page.getByRole("button", { name: "Create Plan" });
    await expect(create).toBeEnabled();

    test.fail();
    await create.click();
    // Waits up to STUCK_LIMIT_MS for "Creating..." to go. A fix may create the plan
    // or show a validation message; either passes.
    await expectNoUiFailures(page);
  });
});
