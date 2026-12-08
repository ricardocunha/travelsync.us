import { expect, test, uiFailureRecords, type Page, type UiFailureLabel } from "../support/api-stubs";

/*
 * Probes for the stubbed-API layer: the `timeout` allowance of the UI-failure
 * check, and the stub helper's catch-all for unstubbed API requests.
 *
 * Same pattern as the probes of the mock-mode layer: a probe that must fail first
 * reaches its state with normal assertions and waits until the check has
 * recorded the failure. Only then does it call test.fail(). If the record never
 * appears, the wait times out before test.fail() and the probe turns red.
 */

const landingHeading = "Pick the best meeting point after the data speaks.";
const probePath = "/probe-timeout";

async function openLandingPage(page: Page) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: landingHeading })).toBeVisible();
}

async function waitForRecord(page: Page, label: UiFailureLabel) {
  await expect.poll(() => uiFailureRecords(page).map((record) => record.label)).toContain(label);
}

/** The page fetches `path` on its own origin; returns whether the fetch resolved or was rejected. */
async function fetchFromPage(page: Page, path: string, method = "GET") {
  return page.evaluate(
    ([url, verb]) =>
      fetch(url, { method: verb }).then(
        () => "resolved",
        () => "rejected",
      ),
    [path, method] as const,
  );
}

test.describe("timeout allowance probes", () => {
  test("allowance: an allowed timed-out request and its console line pass", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: probePath });
    await page.route(`**${probePath}`, (route) => route.abort("timedout"));
    await openLandingPage(page);

    const consoleLine = page.waitForEvent("console", (message) => message.text().includes("net::ERR_TIMED_OUT"));
    expect(await fetchFromPage(page, probePath)).toBe("rejected");
    await consoleLine;

    expect(uiFailureRecords(page)).toEqual([]);
  });

  test("probe: a timed-out request without an allowance fails the test", async ({ page }) => {
    await page.route(`**${probePath}`, (route) => route.abort("timedout"));
    await openLandingPage(page);
    expect(await fetchFromPage(page, probePath)).toBe("rejected");

    await waitForRecord(page, "failed request");

    test.fail();
  });

  test("probe: a timeout allowance does not cover another network failure", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: probePath });
    await page.route(`**${probePath}`, (route) => route.abort());
    await openLandingPage(page);
    expect(await fetchFromPage(page, probePath)).toBe("rejected");

    await waitForRecord(page, "failed request");

    test.fail();
  });

  test("probe: a timeout allowance for another URL does not cover the request", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: "/probe-other-url" });
    await page.route(`**${probePath}`, (route) => route.abort("timedout"));
    await openLandingPage(page);
    expect(await fetchFromPage(page, probePath)).toBe("rejected");

    await waitForRecord(page, "failed request");

    test.fail();
  });

  test("probe: a timeout allowance does not cover a status 500", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: probePath });
    await page.route(`**${probePath}`, (route) => route.fulfill({ status: 500, body: "probe" }));
    await openLandingPage(page);
    expect(await fetchFromPage(page, probePath)).toBe("resolved");

    await waitForRecord(page, "unexpected status");

    test.fail();
  });

  test("probe: a timeout allowance that matches nothing fails the test", async ({ page, uiFailures }) => {
    uiFailures.allow({ kind: "timeout", url: probePath });
    await openLandingPage(page);

    test.fail();
  });
});

test.describe("unstubbed API request probes", () => {
  // The app's API base is on its own origin, so an unstubbed request that slipped
  // through would be answered by the web server with index.html. The fetch must be
  // rejected instead: the catch-all aborted it in the browser.
  for (const method of ["GET", "POST"] as const) {
    test(`probe: an unstubbed ${method} API request is aborted and fails the test`, async ({ page }) => {
      await openLandingPage(page);
      expect(await fetchFromPage(page, "/api/v1/probe-unstubbed", method)).toBe("rejected");

      await waitForRecord(page, "blocked request");

      test.fail();
    });
  }
});
