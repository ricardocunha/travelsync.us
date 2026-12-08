import { apiError, apiPath, expect, json, test, timedOut, type ApiStubs, type Page } from "../support/api-stubs";
import {
  CREATED_PLAN_ID,
  STUB_FIELD,
  STUB_FIELD_AIRPORT_ID,
  stubParticipant,
  stubPlan,
  stubPlanDetail,
  stubReferenceData,
} from "./stub-data";

// Create-plan wizard (/plans/new) against the stubbed API: reference data,
// create, and the airport search on step 2.

const newPlanName = "Stubbed Kickoff";

function referenceDataError(api: ApiStubs) {
  return `Reference data could not be loaded from the Go API at ${api.base}.`;
}

async function openStep(page: Page, step: "2" | "3" | "4") {
  await page.getByRole("button", { name: step, exact: true }).click();
}

/** The plan detail page of the created plan 43, which the wizard opens after a create. */
async function stubCreatedPlanPage(api: ApiStubs, participants: Record<string, unknown>[] = []) {
  await stubPlanDetail(api, {
    plan: stubPlan({ id: CREATED_PLAN_ID, name: newPlanName }),
    participants,
  });
}

async function stageParticipant(page: Page, name: string) {
  await page.getByLabel("Guest name").fill(name);
  await page.getByLabel("Departure city").fill("Quito");
  await expect(page.getByText("1 option found", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Departure airport")).toHaveValue(String(STUB_FIELD_AIRPORT_ID));
  await page.getByRole("button", { name: "Add participant" }).click();
  await expect(page.getByText(name, { exact: true })).toBeVisible();
}

test.describe("wizard reference data, stubbed API", () => {
  test("shows the regions and countries from the API", async ({ page, api }) => {
    await stubReferenceData(api);
    await page.goto("/plans/new");

    await openStep(page, "2");
    await expect(page.getByText("No participants staged yet.")).toBeVisible();
    const country = page.getByLabel("Departure country");
    await country.selectOption({ label: "Stubland" });
    await expect(country).toHaveValue("81");
    await country.selectOption({ label: "Testonia" });
    await expect(country).toHaveValue("82");

    await openStep(page, "3");
    await expect(page.getByRole("button", { name: "Stub Region North" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Stub Region South" })).toBeVisible();
  });

  test("reports an error when the regions request fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/regions") });
    await stubReferenceData(api);
    await api.stub("GET", "/regions", apiError(500, "stub: regions store is down"));
    await page.goto("/plans/new");

    await expect(page.getByText(referenceDataError(api))).toBeVisible();
  });

  test("reports an error when the regions request times out", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: apiPath("/regions") });
    await stubReferenceData(api);
    await api.stub("GET", "/regions", timedOut());
    await page.goto("/plans/new");

    await expect(page.getByText(referenceDataError(api))).toBeVisible();
  });
});

test.describe("wizard create, stubbed API", () => {
  test("Create Plan shows Creating... and then opens the new plan", async ({ page, api }) => {
    await stubReferenceData(api);
    await stubCreatedPlanPage(api);
    const create = await api.stub("POST", "/plans", json(stubPlan({ id: CREATED_PLAN_ID, name: newPlanName }), 201), {
      hold: true,
    });
    await page.goto("/plans/new");

    await page.getByLabel("Plan name").fill(newPlanName);
    await openStep(page, "4");
    await page.getByRole("button", { name: "Create Plan" }).click();
    await expect(page.getByRole("button", { name: "Creating..." })).toBeDisabled();
    await create.waitForRequests();
    create.release();

    await expect(page).toHaveURL(/\/plans\/43$/);
    await expect(page.getByRole("heading", { name: newPlanName, level: 1 })).toBeVisible();
    expect(create.requests()).toHaveLength(1);
    expect(create.requests()[0].body).toMatchObject({ name: newPlanName, organization_id: 1 });
  });

  test("Create Plan sends the staged participant after the plan", async ({ page, api }) => {
    const name = "Nadia";
    const created = stubParticipant({
      id: 704,
      plan_id: CREATED_PLAN_ID,
      guest_name: name,
      departure_city: "Quito",
      departure_airport_id: STUB_FIELD_AIRPORT_ID,
    });
    await stubReferenceData(api);
    await stubCreatedPlanPage(api, [created]);
    await api.stub("GET", "/airports", json([STUB_FIELD]), { query: { city: "Quito" } });
    const create = await api.stub("POST", "/plans", json(stubPlan({ id: CREATED_PLAN_ID, name: newPlanName }), 201));
    const addParticipants = await api.stub("POST", `/plans/${CREATED_PLAN_ID}/participants`, json([created], 201));
    await page.goto("/plans/new");

    await page.getByLabel("Plan name").fill(newPlanName);
    await openStep(page, "2");
    await stageParticipant(page, name);
    await openStep(page, "4");
    await page.getByRole("button", { name: "Create Plan" }).click();

    await expect(page).toHaveURL(/\/plans\/43$/);
    await expect(page.getByRole("heading", { name: newPlanName, level: 1 })).toBeVisible();
    expect(create.requests()).toHaveLength(1);
    expect(addParticipants.requests()).toHaveLength(1);
    expect(addParticipants.requests()[0].order).toBeGreaterThan(create.requests()[0].order);
    expect(addParticipants.requests()[0].body).toMatchObject([
      { guest_name: name, departure_city: "Quito", departure_airport_id: STUB_FIELD_AIRPORT_ID },
    ]);
  });

  test("Create Plan reports an error and stays on the wizard when the create fails", async ({
    page,
    api,
    uiFailures,
  }) => {
    const errorMessage = "stub: create failed";
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans") });
    await stubReferenceData(api);
    await api.stub("POST", "/plans", apiError(500, errorMessage));
    await page.goto("/plans/new");

    await page.getByLabel("Plan name").fill(newPlanName);
    await openStep(page, "4");
    await page.getByRole("button", { name: "Create Plan" }).click();

    // "Request failed" today (error-body bug, see known-bugs.spec.ts); the stub's message after a fix.
    await expect(page.getByText(new RegExp(`^(Request failed|${errorMessage})$`))).toBeVisible();
    await expect(page.getByRole("button", { name: "Create Plan" })).toBeEnabled();
    await expect(page).toHaveURL(/\/plans\/new$/);
  });
});

test.describe("wizard airport search, stubbed API", () => {
  test("shows Searching... until the airports arrive", async ({ page, api }) => {
    await stubReferenceData(api);
    const airports = await api.stub("GET", "/airports", json([STUB_FIELD]), { query: { city: "Quito" }, hold: true });
    await page.goto("/plans/new");
    await openStep(page, "2");

    await page.getByLabel("Departure city").fill("Quito");
    await expect(page.getByText("Searching...", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Departure airport")).toBeDisabled();
    await airports.waitForRequests();
    airports.release();

    await expect(page.getByText("1 option found", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Departure airport")).toHaveValue(String(STUB_FIELD_AIRPORT_ID));
    await expect(page.getByText("Searching...", { exact: true })).toHaveCount(0);
  });

  test("shows no match when the API finds no airport", async ({ page, api }) => {
    await stubReferenceData(api);
    const airports = await api.stub("GET", "/airports", json([]), { query: { city: "Zzzz" } });
    await page.goto("/plans/new");
    await openStep(page, "2");

    await page.getByLabel("Departure city").fill("Zzzz");
    // Mock mode shows the same texts, so prove the stub answered.
    await airports.waitForRequests();

    await expect(page.getByText('No airports found for "Zzzz".')).toBeVisible();
    await expect(page.getByText("No matches yet", { exact: true })).toBeVisible();
  });

  test("reports an error and offers a retry when the airport search fails", async ({ page, api, uiFailures }) => {
    const errorMessage = "stub: airport search failed";
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/airports") });
    await stubReferenceData(api);
    await api.stub("GET", "/airports", apiError(500, errorMessage));
    await page.goto("/plans/new");
    await openStep(page, "2");

    await page.getByLabel("Departure city").fill("Quito");

    // The form tries a second time after 350 ms, then shows the error.
    await expect(page.getByText(new RegExp(`^(Request failed|${errorMessage})$`))).toBeVisible();
    await expect(page.getByText("Searching...", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Retry airport search" })).toBeVisible();
  });
});
