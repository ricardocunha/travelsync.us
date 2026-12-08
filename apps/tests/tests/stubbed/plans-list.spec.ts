import { apiError, apiPath, expect, json, test, timedOut } from "../support/api-stubs";
import { PLAN_NAME, stubPlan } from "./stub-data";

// Plans list (/plans) against the stubbed API: loading, empty, error, timeout.

const loadingPlans = "Loading plans...";
const errorMessage = "stub: plans list failed";

test.describe("plans list, stubbed API", () => {
  test("shows Loading plans... until the plans arrive", async ({ page, api }) => {
    const plans = await api.stub("GET", "/plans", json([stubPlan()]), { hold: true });
    await page.goto("/plans");

    await expect(page.getByText(loadingPlans, { exact: true })).toBeVisible();
    await plans.waitForRequests();
    plans.release();

    await expect(page.getByRole("heading", { name: PLAN_NAME })).toBeVisible();
    await expect(page.getByText(loadingPlans, { exact: true })).toHaveCount(0);
  });

  test("shows the empty state when there are no plans", async ({ page, api }) => {
    await api.stub("GET", "/plans", json([]));
    await page.goto("/plans");

    await expect(page.getByText("No plans yet", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Start with one event window and one team." })).toBeVisible();
    await expect(page.getByText(loadingPlans, { exact: true })).toHaveCount(0);
  });

  test("shows an error when the plans request fails", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans") });
    await api.stub("GET", "/plans", apiError(500, errorMessage));
    await page.goto("/plans");

    // "Request failed" today (error-body bug, see known-bugs.spec.ts); the stub's message after a fix.
    await expect(page.getByText(new RegExp(`^(Request failed|${errorMessage})$`))).toBeVisible();
    await expect(page.getByText(loadingPlans, { exact: true })).toHaveCount(0);
    await expect(page.getByText("No plans yet", { exact: true })).toHaveCount(0);
  });

  test("shows Source: API and the plan card from the API", async ({ page, api }) => {
    const plans = await api.stub("GET", "/plans", json([stubPlan()]), { query: { org_id: "1" } });
    await page.goto("/plans");

    await expect(page.getByText("Source: API", { exact: true })).toBeVisible();
    await expect(page.getByText("Source: Mock", { exact: true })).toHaveCount(0);
    const card = page.getByRole("link", { name: new RegExp(PLAN_NAME) });
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute("href", "/plans/42");
    await expect(card.getByText("Plan #42", { exact: true })).toBeVisible();

    // The app called the API base it was built with: <app origin>/api/v1, with org_id=1.
    const request = plans.requests()[0];
    expect(request.url.startsWith(`${api.base}/plans?`)).toBe(true);
    expect(new URL(request.url).searchParams.get("org_id")).toBe("1");
  });

  test("shows the network error when the plans request times out", async ({ page, api, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: apiPath("/plans") });
    await api.stub("GET", "/plans", timedOut());
    await page.goto("/plans");

    await expect(page.getByText(`Could not reach the Go API at ${api.base}.`)).toBeVisible();
    await expect(page.getByText(loadingPlans, { exact: true })).toHaveCount(0);
    await expect(page.getByText("Source: API", { exact: true })).toBeVisible();
  });
});
