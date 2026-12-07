import { expect, test, type Page } from "./support/ui-failure-check";

// Create-plan wizard. Data created here lives in page memory: after a create,
// move by clicking links, because page.goto or a reload drops it.

async function stageParticipant(page: Page, name: string, city: string) {
  await page.getByLabel("Guest name").fill(name);
  await page.getByLabel("Departure city").fill(city);
  await expect(page.getByText("1 option found", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add participant" }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
}

test.describe("create-plan wizard", () => {
  test("a created plan appears in the plans list next to the seeded plan", async ({ page }) => {
    await page.goto("/plans/new");
    await page.getByLabel("Plan name").fill("Lisbon Kickoff");
    await page.getByRole("button", { name: "4", exact: true }).click();
    await page.getByRole("button", { name: "Create Plan" }).click();
    await expect(page.getByRole("heading", { name: "Lisbon Kickoff" })).toBeVisible();

    // Links only from here: the header logo, then "Review plans".
    await page.getByRole("link", { name: "TravelSync" }).click();
    await page.getByRole("link", { name: "Review plans" }).click();

    await expect(page.getByRole("heading", { name: "Your plans" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Lisbon Kickoff/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Q2 Engineering Offsite/ })).toBeVisible();
  });

  test("Continue, Back and the step buttons move between steps and keep the draft", async ({ page }) => {
    await page.goto("/plans/new");
    await page.getByLabel("Plan name").fill("Step Walk");

    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Capture the departure map" })).toBeVisible();
    await page.getByRole("button", { name: "Back" }).click();
    await expect(page.getByRole("heading", { name: "Plan basics & guardrails" })).toBeVisible();
    await expect(page.getByLabel("Plan name")).toHaveValue("Step Walk");

    await page.getByRole("button", { name: "4", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Review & create" })).toBeVisible();
    await page.getByRole("button", { name: "3", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Optional region filter" })).toBeVisible();

    await page.getByRole("button", { name: "Europe" }).click();
    await page.getByRole("button", { name: "4", exact: true }).click();
    await expect(page.getByText("Region filters: 1")).toBeVisible();

    await page.getByRole("button", { name: "Create Plan" }).click();
    await expect(page.getByRole("heading", { name: "Step Walk" })).toBeVisible();
    await expect(page.getByText("Filters", { exact: true })).toBeVisible();
    await expect(page.getByText("Europe", { exact: true })).toBeVisible();
  });

  test("Create Plan validates the name and the event window", async ({ page }) => {
    await page.goto("/plans/new");

    await page.getByRole("button", { name: "4", exact: true }).click();
    await page.getByRole("button", { name: "Create Plan" }).click();
    await expect(page.getByText("Plan name is required before saving.")).toBeVisible();
    await expect(page).toHaveURL(/\/plans\/new$/);

    await page.getByRole("button", { name: "1", exact: true }).click();
    await page.getByLabel("Plan name").fill("Backwards Window");
    await page.getByLabel("Event start").fill("2026-04-10T10:00");
    await page.getByLabel("Event end").fill("2026-04-06T10:00");
    await page.getByRole("button", { name: "4", exact: true }).click();
    await page.getByRole("button", { name: "Create Plan" }).click();
    await expect(page.getByText("Event end must be after event start.")).toBeVisible();
    await expect(page).toHaveURL(/\/plans\/new$/);
  });

  test("participant form validates, stages and removes travelers", async ({ page }) => {
    await page.goto("/plans/new");
    await page.getByLabel("Plan name").fill("Staging Check");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("No participants staged yet.")).toBeVisible();

    await page.getByRole("button", { name: "Add participant" }).click();
    await expect(page.getByText("Participant name is required.")).toBeVisible();

    await page.getByLabel("Guest name").fill("Carlos");
    await page.getByRole("button", { name: "Add participant" }).click();
    await expect(
      page.getByText("Choose a departure city and airport before adding the participant."),
    ).toBeVisible();

    await page.getByLabel("Departure city").fill("Miami");
    await expect(page.getByText("1 option found", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Add participant" }).click();
    await expect(page.getByText("Carlos", { exact: true })).toBeVisible();
    await stageParticipant(page, "Dana", "Toronto");

    await page.getByRole("button", { name: "4", exact: true }).click();
    await expect(page.getByText("Participants staged: 2")).toBeVisible();

    await page.getByRole("button", { name: "2", exact: true }).click();
    const removeButtons = page.getByRole("button", { name: "Remove", exact: true });
    await expect(removeButtons).toHaveCount(2);
    await removeButtons.first().click();
    await expect(page.getByText("Carlos", { exact: true })).toHaveCount(0);
    await expect(page.getByText("Dana", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "4", exact: true }).click();
    await expect(page.getByText("Participants staged: 1")).toBeVisible();

    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("No participants staged yet.")).toBeVisible();

    await page.getByRole("button", { name: "4", exact: true }).click();
    await expect(page.getByText("Participants staged: 0")).toBeVisible();
  });

  test("airport search reports no match, retries, and recovers", async ({ page }) => {
    await page.goto("/plans/new");
    await page.getByRole("button", { name: "Continue" }).click();

    const noMatch = page.getByText('No airports found for "Zzzz".');
    await page.getByLabel("Departure city").fill("Zzzz");
    await expect(noMatch).toBeVisible();
    await expect(page.getByText("No matches yet", { exact: true })).toBeVisible();

    // Retry clears the message and searches again. The mock answers after a 90 ms
    // timer, too short to poll for reliably, so the page clock is paused until the
    // test has seen the message go, then resumed for the new answer.
    await page.clock.install();
    await page.clock.pauseAt(Date.now() + 60_000);
    await page.getByRole("button", { name: "Retry airport search" }).click();
    await expect(noMatch).toBeHidden();
    await page.clock.resume();
    await expect(noMatch).toBeVisible();

    await page.getByLabel("Departure city").fill("Miami");
    await expect(page.getByText("1 option found", { exact: true })).toBeVisible();
    await expect(noMatch).toHaveCount(0);
    await expect(page.getByLabel("Departure airport")).toHaveValue("103");
  });
});
