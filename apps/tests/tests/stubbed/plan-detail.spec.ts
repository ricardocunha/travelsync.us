import { apiError, apiPath, expect, json, test, timedOut, type Page } from "../support/api-stubs";
import {
  BOGOTA,
  COMPLETED_SEARCH,
  LISBON,
  PLAN_NAME,
  STUB_FIELD,
  STUB_FIELD_AIRPORT_ID,
  destinationDetail,
  destinationResults,
  routeText,
  stubParticipant,
  stubPlan,
  stubPlanDetail,
  totalsLine,
} from "./stub-data";

// Plan detail (/plans/42) against the stubbed API. Every GET the page makes on
// load is stubbed by stubPlanDetail; a test overrides one call by stubbing it again.
// Messages print at the bottom of the page (PlanDetailPage.tsx:919).

const planHeading = (page: Page, name = PLAN_NAME) => page.getByRole("heading", { name, level: 1 });
const loadingPlan = "Loading plan...";
const loadingRoutes = "Loading routes...";
const loadingRouteStats = "Loading route stats...";

/** Route-detail buttons, one per ranked card, in rank order. */
const routeButtons = (page: Page) => page.getByRole("button", { name: /^View(ing)? route detail$/ });

async function openPlan(page: Page) {
  await page.goto("/plans/42");
  await expect(planHeading(page)).toBeVisible();
}

async function openPlanWithResults(page: Page) {
  await openPlan(page);
  await expect(page.getByText(totalsLine(LISBON))).toBeVisible();
  await expect(page.getByText(routeText(LISBON))).toBeVisible();
}

test.describe("plan detail first load, stubbed API", () => {
  test("shows Loading plan... until the plan arrives", async ({ page, api }) => {
    await stubPlanDetail(api);
    const plan = await api.stub("GET", "/plans/42", json(stubPlan()), { hold: true });
    await page.goto("/plans/42");

    await expect(page.getByText(loadingPlan, { exact: true })).toBeVisible();
    await plan.waitForRequests();
    plan.release();

    await expect(planHeading(page)).toBeVisible();
    await expect(page.getByText(loadingPlan, { exact: true })).toHaveCount(0);
  });

  test("shows the plan, its travelers and its region filter", async ({ page, api }) => {
    await stubPlanDetail(api);
    await openPlan(page);

    await expect(page.getByText("Priya", { exact: true })).toBeVisible();
    await expect(page.getByText("Tomas", { exact: true })).toBeVisible();
    await expect(page.getByText("Filters", { exact: true })).toBeVisible();
    await expect(page.getByText("Stub Region North", { exact: true })).toBeVisible();
  });

  test("shows an error when the plan request fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans/42") });
    await stubPlanDetail(api, { planAnswer: apiError(500, "stub: plan store is down") });
    await page.goto("/plans/42");

    await expect(page.getByText("This plan could not be loaded.")).toBeVisible();
    await expect(page.getByText(loadingPlan, { exact: true })).toHaveCount(0);
  });

  test("shows an error when the plan request times out", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: apiPath("/plans/42") });
    await stubPlanDetail(api, { planAnswer: timedOut() });
    await page.goto("/plans/42");

    await expect(page.getByText("This plan could not be loaded.")).toBeVisible();
    await expect(page.getByText(loadingPlan, { exact: true })).toHaveCount(0);
  });
});

test.describe("plan detail search data, stubbed API", () => {
  test("shows the empty state when no destination is scored", async ({ page, api }) => {
    await stubPlanDetail(api);
    await openPlan(page);

    await expect(page.getByText("No scored destinations yet.")).toBeVisible();
    await expect(page.getByText(/^Comparison picks/)).toHaveCount(0);
  });

  test("shows four ranked destinations and the first one's route detail", async ({ page, api }) => {
    await stubPlanDetail(api, { withResults: true });
    await openPlanWithResults(page);

    await expect(page.getByRole("button", { name: /^(Compare|Remove) / })).toHaveText([
      "Compare Lisbon",
      "Compare Bogota",
      "Compare Denver",
      "Compare Lima",
    ]);
    // Card heading plus detail-panel heading.
    await expect(page.getByRole("heading", { name: "Lisbon", exact: true })).toHaveCount(2);
    await expect(routeButtons(page).first()).toHaveText("Viewing route detail");
  });

  test("keeps the plan and reports an error when the ranked results fail", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans/42/destinations") });
    await stubPlanDetail(api, { resultsAnswer: apiError(500, "stub: results store is down") });
    await openPlan(page);

    await expect(page.getByText("Plan loaded, but ranked destination data could not be loaded.")).toBeVisible();
    await expect(planHeading(page)).toBeVisible();
  });
});

test.describe("route detail and comparison, stubbed API", () => {
  test("shows Loading routes... until another destination's detail arrives", async ({ page, api }) => {
    await stubPlanDetail(api, { withResults: true });
    const bogota = await api.stub("GET", `/plans/42/destinations/${BOGOTA.id}`, json(destinationDetail(BOGOTA)), {
      hold: true,
    });
    await openPlanWithResults(page);

    await routeButtons(page).nth(1).click();
    await expect(page.getByText(loadingRoutes, { exact: true })).toBeVisible();
    await bogota.waitForRequests();
    bogota.release();

    await expect(page.getByRole("heading", { name: "Bogota", exact: true })).toHaveCount(2);
    await expect(page.getByText(routeText(BOGOTA))).toBeVisible();
    await expect(page.getByText(loadingRoutes, { exact: true })).toHaveCount(0);
  });

  test("reports an error when the first destination's detail fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath(`/plans/42/destinations/${LISBON.id}`) });
    await stubPlanDetail(api, { withResults: true });
    await api.stub("GET", `/plans/42/destinations/${LISBON.id}`, apiError(500, "stub: detail store is down"));
    await openPlan(page);

    await expect(page.getByText("Destination detail could not be loaded.")).toBeVisible();
    await expect(page.getByText(loadingRoutes, { exact: true })).toHaveCount(0);
  });

  test("shows Loading route stats... until the compared details arrive", async ({ page, api }) => {
    await stubPlanDetail(api, { withResults: true });
    await openPlanWithResults(page);
    const held = [
      await api.stub("GET", `/plans/42/destinations/${LISBON.id}`, json(destinationDetail(LISBON)), { hold: true }),
      await api.stub("GET", `/plans/42/destinations/${BOGOTA.id}`, json(destinationDetail(BOGOTA)), { hold: true }),
    ];

    await page.getByRole("button", { name: "Compare Lisbon" }).click();
    await page.getByRole("button", { name: "Compare Bogota" }).click();
    await expect(page.getByRole("heading", { name: "Side-by-side destination board" })).toBeVisible();
    await expect(page.getByText(loadingRouteStats, { exact: true })).toHaveCount(2);
    for (const stub of held) {
      await stub.waitForRequests();
      stub.release();
    }

    await expect(page.getByText(/^\d+ sampled routes/)).toHaveCount(2);
    await expect(page.getByText(loadingRouteStats, { exact: true })).toHaveCount(0);
  });

  test("reports an error when a compared detail fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath(`/plans/42/destinations/${BOGOTA.id}`) });
    await stubPlanDetail(api, { withResults: true });
    await api.stub("GET", `/plans/42/destinations/${BOGOTA.id}`, apiError(500, "stub: detail store is down"));
    await openPlanWithResults(page);

    await page.getByRole("button", { name: "Compare Lisbon" }).click();
    await page.getByRole("button", { name: "Compare Bogota" }).click();

    await expect(page.getByText("Some comparison details could not be loaded.")).toBeVisible();
    await expect(page.getByText("Route stats unavailable").first()).toBeVisible();
  });

  test("a fourth comparison pick is refused", async ({ page, api }) => {
    await stubPlanDetail(api, { withResults: true });
    await openPlanWithResults(page);

    await page.getByRole("button", { name: "Compare Lisbon" }).click();
    await page.getByRole("button", { name: "Compare Bogota" }).click();
    await page.getByRole("button", { name: "Compare Denver" }).click();
    await expect(page.getByText("Comparison picks 3/3")).toBeVisible();

    await page.getByRole("button", { name: "Compare Lima" }).click();

    await expect(page.getByText("You can compare up to 3 destinations at a time.")).toBeVisible();
    await expect(page.getByText("Comparison picks 3/3")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Lima" })).toHaveCount(0);
  });
});

test.describe("plan detail actions, stubbed API", () => {
  test("Save basics shows Saving... and then the saved plan", async ({ page, api }) => {
    const newName = "Stubbed Offsite Renamed";
    await stubPlanDetail(api);
    const save = await api.stub("PUT", "/plans/42", json(stubPlan({ name: newName })), { hold: true });
    await openPlan(page);

    await page.getByLabel("Plan name").fill(newName);
    await page.getByRole("button", { name: "Save basics" }).click();
    await expect(page.getByRole("button", { name: "Saving..." })).toBeDisabled();
    await save.waitForRequests();
    save.release();

    await expect(page.getByText("Plan basics saved.")).toBeVisible();
    await expect(planHeading(page, newName)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save basics" })).toBeEnabled();
    expect(save.requests()).toHaveLength(1);
    expect(save.requests()[0].body).toMatchObject({ name: newName, organization_id: 1 });
  });

  test("Save basics reports an error when the save fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans/42") });
    await stubPlanDetail(api);
    await api.stub("PUT", "/plans/42", apiError(500, "stub: save failed"));
    await openPlan(page);

    await page.getByLabel("Plan name").fill("Stubbed Offsite Unsaved");
    await page.getByRole("button", { name: "Save basics" }).click();

    await expect(page.getByText("Unable to save plan basics.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save basics" })).toBeEnabled();
  });

  async function fillNewParticipant(page: Page, name: string) {
    await page.getByLabel("Guest name").fill(name);
    await page.getByLabel("Departure city").fill("Quito");
    await expect(page.getByText("1 option found", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Departure airport")).toHaveValue(String(STUB_FIELD_AIRPORT_ID));
  }

  test("Add participant adds the traveler the API returns", async ({ page, api }) => {
    const name = "Nadia";
    await stubPlanDetail(api);
    await api.stub("GET", "/airports", json([STUB_FIELD]), { query: { city: "Quito" } });
    const add = await api.stub(
      "POST",
      "/plans/42/participants",
      json(
        [
          stubParticipant({
            id: 703,
            guest_name: name,
            departure_city: "Quito",
            departure_airport_id: STUB_FIELD_AIRPORT_ID,
          }),
        ],
        201,
      ),
    );
    await openPlan(page);

    await fillNewParticipant(page, name);
    await page.getByRole("button", { name: "Add participant" }).click();

    await expect(page.getByText("Participant added.")).toBeVisible();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    expect(add.requests()).toHaveLength(1);
    expect(add.requests()[0].body).toMatchObject([
      { guest_name: name, departure_city: "Quito", departure_airport_id: STUB_FIELD_AIRPORT_ID },
    ]);
  });

  test("Add participant reports an error when the API fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans/42/participants") });
    await stubPlanDetail(api);
    await api.stub("GET", "/airports", json([STUB_FIELD]), { query: { city: "Quito" } });
    await api.stub("POST", "/plans/42/participants", apiError(500, "stub: participant store is down"));
    await openPlan(page);

    await fillNewParticipant(page, "Nadia");
    await page.getByRole("button", { name: "Add participant" }).click();

    await expect(page.getByText("Unable to add participant.")).toBeVisible();
  });

  test("Run destination search shows Running... and then the ranked results", async ({ page, api }) => {
    await stubPlanDetail(api);
    const search = await api.stub("POST", "/plans/42/search", json(COMPLETED_SEARCH), { hold: true });
    await openPlan(page);
    await expect(page.getByText("No scored destinations yet.")).toBeVisible();
    // From now on the ranked results list has four destinations.
    await api.stub("GET", "/plans/42/destinations", json(destinationResults()));

    await page.getByRole("button", { name: "Run destination search" }).click();
    await expect(page.getByRole("button", { name: "Running..." })).toBeDisabled();
    await search.waitForRequests();
    search.release();

    await expect(page.getByText("Destination search completed.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Run destination search" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Compare Lima" })).toBeVisible();
    expect(search.requests()).toHaveLength(1);
  });

  test("Run destination search reports a search with no results", async ({ page, api }) => {
    await stubPlanDetail(api);
    await api.stub("POST", "/plans/42/search", json({ ...COMPLETED_SEARCH, destinations: 0 }));
    await openPlan(page);

    await page.getByRole("button", { name: "Run destination search" }).click();

    await expect(
      page.getByText("Search completed, but no viable destinations were scored for the current constraints."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Run destination search" })).toBeEnabled();
  });

  test("Run destination search reports an error when the search fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans/42/search") });
    await stubPlanDetail(api);
    await api.stub("POST", "/plans/42/search", apiError(500, "stub: search failed"));
    await openPlan(page);

    await page.getByRole("button", { name: "Run destination search" }).click();

    await expect(page.getByText("Unable to run destination search.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Run destination search" })).toBeEnabled();
  });
});
