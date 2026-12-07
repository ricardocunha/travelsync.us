import {
  GOOGLE_FONTS_STUB_HEADER,
  GOOGLE_FONTS_STUB_HEADER_VALUE,
  expect,
  recordUiFailure,
  test,
  uiFailureRecords,
  type Page,
  type UiFailureLabel,
} from "./support/ui-failure-check";

/*
 * Probes: self-tests that prove the UI-failure check catches each kind of failure.
 *
 * Each probe that must fail first reaches its state with normal assertions,
 * triggers the failure, and waits until the check has recorded it. Only then does
 * it call test.fail() inside the body. A failure before that line, including a
 * record that never appears, is a real failure and turns the suite red. After
 * test.fail(), the check fails the test when the body ends.
 */

const landingHeading = "Pick the best meeting point after the data speaks.";

async function openLandingPage(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: landingHeading })).toBeVisible();
}

async function waitForRecord(page: Page, label: UiFailureLabel) {
  await expect.poll(() => uiFailureRecords(page).map((record) => record.label)).toContain(label);
}

test.describe("UI-failure check probes", () => {
  test("probe: an uncaught page error fails the test", async ({ page }) => {
    await openLandingPage(page);

    await page.evaluate(() => {
      window.setTimeout(() => {
        throw new Error("probe-page-error");
      }, 0);
    });
    await waitForRecord(page, "page error");

    test.fail();
  });

  test("probe: a console.error fails the test", async ({ page }) => {
    await openLandingPage(page);

    await page.evaluate(() => {
      console.error("probe-console-error");
    });
    await waitForRecord(page, "console.error");

    test.fail();
  });

  test("probe: an app response with status 500 fails the test", async ({ page }) => {
    await page.route("**/probe-status", (route) => route.fulfill({ status: 500, body: "probe" }));
    await openLandingPage(page);
    const response = page.waitForResponse("**/probe-status");
    const status = await page.evaluate(() => fetch("/probe-status").then((result) => result.status));
    expect(status).toBe(500);
    await response;

    await waitForRecord(page, "unexpected status");

    test.fail();
  });

  test("allowance: an allowed status 500 and its console line pass", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: "/probe-status" });
    await page.route("**/probe-status", (route) => route.fulfill({ status: 500, body: "probe" }));
    await openLandingPage(page);

    const response = page.waitForResponse("**/probe-status");
    const consoleLine = page.waitForEvent("console", (message) =>
      message.text().includes("the server responded with a status of 500"),
    );
    const status = await page.evaluate(() => fetch("/probe-status").then((result) => result.status));
    expect(status).toBe(500);
    await response;
    await consoleLine;

    expect(uiFailureRecords(page)).toEqual([]);
  });

  test("allowance: allowing 503 does not cover a 500", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 503, url: "/probe-status" });
    await page.route("**/probe-status", (route) => route.fulfill({ status: 500, body: "probe" }));
    await openLandingPage(page);
    const response = page.waitForResponse("**/probe-status");
    const status = await page.evaluate(() => fetch("/probe-status").then((result) => result.status));
    expect(status).toBe(500);
    await response;

    await waitForRecord(page, "unexpected status");

    test.fail();
  });

  test("allowance: an allowance that matches nothing fails the test", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "status", status: 500, url: "/probe-status" });
    await openLandingPage(page);

    test.fail();
  });

  test("probe: the not-found screen without the opt-in fails the test", async ({ page }) => {
    await page.goto("/probe-not-a-route");
    await expect(page.getByRole("heading", { name: "Page not found" })).toBeVisible();

    test.fail();
  });

  test("probe: a stuck loading text fails the test after the limit", async ({ page }) => {
    await openLandingPage(page);
    await page.evaluate(() => {
      const stuck = document.createElement("p");
      stuck.textContent = "Loading plans...";
      document.body.append(stuck);
    });
    await expect(page.getByText("Loading plans...", { exact: true })).toBeVisible();

    test.fail();
  });

  test("probe: a request to another origin is blocked and fails the test", async ({ page }) => {
    await openLandingPage(page);
    const outcome = await page.evaluate(() =>
      fetch("http://127.0.0.1:4999/probe-blocked").then(
        () => "resolved",
        () => "rejected",
      ),
    );
    expect(outcome).toBe("rejected");

    await waitForRecord(page, "blocked request");

    test.fail();
  });

  test("Google Fonts stylesheet is answered in the browser", async ({ page }) => {
    const fontsResponse = page.waitForResponse((response) =>
      response.url().startsWith("https://fonts.googleapis.com/"),
    );
    await openLandingPage(page);

    const response = await fontsResponse;
    expect(response.status()).toBe(200);
    expect(response.headers()[GOOGLE_FONTS_STUB_HEADER]).toBe(GOOGLE_FONTS_STUB_HEADER_VALUE);
  });

  test("probe: a helper can add a record and fail the test", async ({ page }) => {
    await openLandingPage(page);

    test.fail();
    recordUiFailure(page, "failed request", "probe-custom-record");
  });
});
