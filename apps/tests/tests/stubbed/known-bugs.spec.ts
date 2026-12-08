import { apiError, apiPath, expect, expectNoUiFailures, json, test } from "../support/api-stubs";
import {
  BOGOTA,
  COMPLETED_SEARCH,
  CREATED_PLAN_ID,
  LISBON,
  PLAN_NAME,
  STUB_FIELD,
  STUB_FIELD_AIRPORT_ID,
  destinationResults,
  routeText,
  stubPlan,
  stubPlanDetail,
  stubReferenceData,
  totalsLine,
} from "./stub-data";

/*
 * Expected-fail tests for UI bugs that only show against the stubbed API.
 * Each test reaches the faulty state with normal assertions, then calls
 * test.fail() inside the body and asserts the correct behaviour. While the bug
 * exists the test fails and the suite stays green; once the bug is fixed the test
 * passes, Playwright reports it as unexpected, and test.fail() should be removed.
 */

test.describe("known UI bugs against the stubbed API (expected to fail)", () => {
  // Bug: the client sets no time limit on API requests (api.ts:439-480), so a
  // response that never arrives leaves "Loading plans..." on screen for good.
  test("a plans response that never arrives does not leave Loading plans... stuck", async ({ page, api }) => {
    const plans = await api.stub("GET", "/plans", json([stubPlan()]), { hold: true });
    await page.goto("/plans");
    await expect(page.getByText("Loading plans...", { exact: true })).toBeVisible();
    await plans.waitForRequests();

    // Held to the end on purpose: the request is never answered.
    test.fail();
    // Waits up to STUCK_LIMIT_MS for "Loading plans..." to go.
    await expectNoUiFailures(page);
  });

  // Bug: the client reads the error message from `payload.error?.message`
  // (api.ts:465-467), but the API sends `{"error":"<code>","message":"<text>"}`
  // with the message at the top level (apps/api/internal/handler/response.go:13-16).
  // Every API error therefore shows "Request failed".
  test("the plans list shows the API's error message", async ({ page, api, uiFailures }) => {
    const message = "stub: plans store is down";
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans") });
    await api.stub("GET", "/plans", apiError(500, message));
    await page.goto("/plans");
    await expect(page.getByText("Loading plans...", { exact: true })).toHaveCount(0);
    await expect(page.getByText("No plans yet", { exact: true })).toHaveCount(0);
    // The error state is reached: "Request failed" today, the stub's message after a fix.
    await expect(page.getByText(new RegExp(`^(Request failed|${message})$`))).toBeVisible();

    test.fail();
    await expect(page.getByText(message)).toBeVisible();
  });

  // Bug: when the first destination's detail fails during "Run destination search",
  // loadDestinationDetail sets "Destination detail could not be loaded." and
  // handleRunSearch then overwrites it with "Destination search completed."
  // (PlanDetailPage.tsx:132-133, 286-297).
  test("Run destination search keeps the failed detail message", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath(`/plans/42/destinations/${LISBON.id}`) });
    await stubPlanDetail(api);
    await api.stub("POST", "/plans/42/search", json(COMPLETED_SEARCH));
    await api.stub("GET", `/plans/42/destinations/${LISBON.id}`, apiError(500, "stub: detail store is down"));
    await page.goto("/plans/42");
    await expect(page.getByRole("heading", { name: PLAN_NAME, level: 1 })).toBeVisible();
    await expect(page.getByText("No scored destinations yet.")).toBeVisible();
    // From now on the ranked results list has four destinations.
    await api.stub("GET", "/plans/42/destinations", json(destinationResults()));

    await page.getByRole("button", { name: "Run destination search" }).click();
    await expect(page.getByRole("button", { name: "Compare Lisbon" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Run destination search" })).toBeEnabled();

    test.fail();
    await expect(page.getByText("Destination detail could not be loaded.")).toBeVisible();
  });

  // Bug: when another destination's detail fails, the panel is headed with the new
  // destination but keeps the previous destination's totals and routes
  // (PlanDetailPage.tsx:126-136, 731-745): loadDestinationDetail sets the new id
  // before the request and does not clear the old detail on failure.
  test("a failed route detail does not show the previous destination's routes", async ({
    page,
    api,
    uiFailures,
  }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath(`/plans/42/destinations/${BOGOTA.id}`) });
    await stubPlanDetail(api, { withResults: true });
    await api.stub("GET", `/plans/42/destinations/${BOGOTA.id}`, apiError(500, "stub: detail store is down"));
    await page.goto("/plans/42");
    await expect(page.getByText(totalsLine(LISBON))).toBeVisible();
    await expect(page.getByText(routeText(LISBON))).toBeVisible();

    const routeButtons = page.getByRole("button", { name: /^View(ing)? route detail$/ });
    await routeButtons.nth(1).click();
    await expect(page.getByText("Destination detail could not be loaded.")).toBeVisible();
    await expect(routeButtons.nth(1)).toHaveText("Viewing route detail");

    test.fail();
    await expect(page.getByText(totalsLine(LISBON))).toHaveCount(0);
    await expect(page.getByText(routeText(LISBON))).toHaveCount(0);
  });

  // Bug: the wizard creates the plan, then adds the staged participants. When the
  // second call fails it shows the error and offers "Create Plan" again, and a
  // second click creates a second plan (NewPlanPage.tsx:129-139).
  test("a failed participant add does not lead to a duplicate plan", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath(`/plans/${CREATED_PLAN_ID}/participants`) });
    await stubReferenceData(api);
    await api.stub("GET", "/airports", json([STUB_FIELD]), { query: { city: "Quito" } });
    const create = await api.stub(
      "POST",
      "/plans",
      json(stubPlan({ id: CREATED_PLAN_ID, name: "Duplicate Probe" }), 201),
    );
    const addParticipants = await api.stub(
      "POST",
      `/plans/${CREATED_PLAN_ID}/participants`,
      apiError(500, "stub: participant store is down"),
    );
    await page.goto("/plans/new");
    await page.getByLabel("Plan name").fill("Duplicate Probe");
    await page.getByRole("button", { name: "2", exact: true }).click();
    await page.getByLabel("Guest name").fill("Nadia");
    await page.getByLabel("Departure city").fill("Quito");
    await expect(page.getByLabel("Departure airport")).toHaveValue(String(STUB_FIELD_AIRPORT_ID));
    await page.getByRole("button", { name: "Add participant" }).click();
    await expect(page.getByText("Nadia", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "4", exact: true }).click();

    const createButton = page.getByRole("button", { name: "Create Plan" });
    await createButton.click();
    await expect(page.getByText(/^(Request failed|stub: participant store is down)$/)).toBeVisible();
    await expect(createButton).toBeEnabled();
    expect(create.count()).toBe(1);
    expect(addParticipants.count()).toBe(1);

    test.fail();
    if (await createButton.isVisible()) {
      // Wait until a stub has received the POST this click sends (a fix may send
      // none, or only the participants), then for the button to settle.
      const postsBefore = create.count() + addParticipants.count();
      await createButton.click();
      await expect
        .poll(() => create.count() + addParticipants.count(), { timeout: 5000 })
        .toBeGreaterThan(postsBefore)
        .catch(() => undefined);
      await expect(createButton).toBeEnabled();
    }
    expect(create.count(), "duplicate plan").toBe(1);
  });
});
