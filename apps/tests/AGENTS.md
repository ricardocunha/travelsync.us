# Tests Workspace Guide

## Scope

`apps/tests` owns browser-level validation for Travel Sync.

Current responsibilities:

- Playwright coverage of every route of the React app in `apps/web`
- end-to-end journey checks for plan creation, participants, destination search and comparison
- a shared UI-failure check that every browser test runs under
- stable browser artifacts under `apps/tests/output/playwright`

This workspace should not own:

- component unit tests
- backend unit tests
- frontend build configuration

## Current Setup

- Playwright starts the frontend through the root `dev:web:test` script on port 4173, with `VITE_ENABLE_MOCK=true`.
- All browser tests run against frontend mock mode: the app answers from data held in browser memory. No test reaches the Go API or a database.
- Two projects run every test:
  - `chromium`: Desktop Chrome
  - `mobile-chromium`: Pixel 7 (412 px wide). Below 640 px the header shows only the logo and "New Plan".
- All projects use `locale: "en-US"` and `timezoneId: "UTC"`.
- Spec files in `tests/`:
  - `plans.spec.ts`: the original five journeys (landing page, wizard create, add participant, destination search, comparison)
  - `routes.spec.ts`: `/`, `/plans`, `/plans/new`, `/plans/:planId`, `/plans/abc`, `/plans/999` and the 404 page
  - `header.spec.ts`: header links; one test per viewport, each skipped on the other project
  - `wizard.spec.ts`: Back, Continue, step buttons, region filter, validation, participant staging and Remove, airport "no match"
  - `plan-detail.spec.ts`: "Save basics", route switching, comparison picks
  - `known-bugs.spec.ts`: expected-fail tests for known bugs
  - `ui-failure-check.spec.ts`: probes that prove the UI-failure check catches each kind of failure
- `tests/support/ui-failure-check.ts`: the shared check.

## The UI-failure check

Every spec file imports `test` and `expect` from `./support/ui-failure-check`, never from `@playwright/test`. An automatic fixture watches the page and, when the test body ends (also when it passed), fails the test with one message listing every record. Each record starts with one of these labels:

| Label | Recorded when |
|---|---|
| `page error` | the page throws an uncaught error or has an unhandled promise rejection |
| `console.error` | the page logs at level error |
| `blocked request` | an http(s) request goes to an origin that is not the app's and is not Google Fonts; the check aborts it in the browser |
| `failed request` | a request fails for a reason other than `net::ERR_ABORTED` and was not blocked by the check |
| `unexpected status` | a response has status 400 or higher and no allowance covers it |
| `not-found screen` | the heading "Page not found" is visible when the test ends and the test did not opt in |
| `stuck text` | a stuck text is still visible `STUCK_LIMIT_MS` (5000 ms) after the test body ended |
| `unused allowance` | the test declared an allowance and nothing matched it |

Stuck texts, matched exactly: "Loading plans...", "Loading plan...", "Loading routes...", "Loading route stats...", "Creating...", "Saving...", "Running...", "Searching...".

The app origin comes from the project's `baseURL`. The check does not assume mock mode, so it can be reused against a server with mock mode off.

A blocked request is reported once as `blocked request`, not also as `failed request`. Chromium still logs its own "Failed to load resource: net::ERR_FAILED" line for it, which is recorded as `console.error`.

### Exemptions

Only these two, each a named constant in `ui-failure-check.ts`:

- `GOOGLE_FONTS_STYLESHEET_ORIGIN`: the `https://fonts.googleapis.com` stylesheet imported by `apps/web/src/styles.css` is answered in the browser with status 200, an empty `text/css` body and the header `x-ui-failure-check: google-fonts-stub`, so runs need no internet.
- `BROWSER_CANCELLED_REQUEST_ERROR`: `net::ERR_ABORTED`, which the browser reports for requests it cancels itself, for example when the page navigates away.

Add an exemption only when the check trips on something that is not an app failure: one named, commented constant matched on the exact URL or message, listed here.

### Allowances and the 404 opt-in

Ask for the `uiFailures` fixture:

```ts
test("shows the error state", async ({ page, uiFailures }) => {
  uiFailures.allow({ kind: "status", status: 500, url: "/api/v1/plans" });
  // ...
});
```

- An allowance covers only responses with exactly that status whose URL matches (a substring or a `RegExp`), plus Chromium's console line for them ("Failed to load resource: the server responded with a status of 500", matched on the line's source URL). It covers no page error, no other console line, no blocked request and no stuck text.
- An allowance that matches nothing fails the test (`unused allowance`).
- `uiFailures.allowNotFoundScreen()` lets a test end on the "Page not found" screen.

### Helpers

- `recordUiFailure(page, label, detail)`: add a record from a helper.
- `uiFailureRecords(page)` or `uiFailures.records()`: the records so far.
- `expectNoUiFailures(page)`: run the check now, mid-test (waits up to `STUCK_LIMIT_MS` for stuck texts).
- `waitForOutcome(page, locator)`: wait until the locator is visible or a failure was recorded.
- A route a test registers with `page.route` runs before the check's own route, so test stubs win.

## Expected-fail tests

An expected-fail test is a test for a known bug. It passes while the bug exists and fails once the bug is fixed.

How to write one:

1. Reach the faulty state first with normal assertions (the input holds the faulty value, the button is visible and enabled). A failure here is a real failure.
2. Call `test.fail()` inside the body, after those steps.
3. Assert the correct behaviour, usually with `waitForOutcome` and `expectNoUiFailures` so the error names the symptom.
4. Add a comment naming the bug and the code lines.

If the bug is fixed, Playwright reports the test as unexpectedly passing: remove `test.fail()` and keep it as a normal test.

Known bugs (`known-bugs.spec.ts`):

- invalid event timezone saved on plan detail: `page error` "Invalid time zone", the page goes blank
- two-letter currency in the wizard: `page error` "Invalid currency code" on the new plan's page
- cleared "Event start" in the wizard: `stuck text` "Creating...", with `page error` "Invalid time value"

The probes in `ui-failure-check.spec.ts` use the same pattern, with one more step: a probe that waits for a record calls `test.fail()` only after the record appears. If the check stops recording that failure, the wait times out before `test.fail()` and the probe turns red.

Assert only what the bug breaks. Don't wait for the success message or page that one particular fix would show: a fix that rejects the input instead must also make the test pass.

## Local Rules

- Use role, label and text locators. No `getByTestId`, CSS-class, id or XPath selectors.
- Labels include their hint text ("Guest email" carries "Optional"; "Departure airport" carries "Searching...", "No matches yet" or "N option(s) found"). Use `exact: true` for names that collide, such as header "New Plan" and "Create new plan".
- Mock data lives in page memory: `page.goto` or a reload drops created plans and participants. After creating something, move by clicking links.
- Keep tests focused on real user journeys, not implementation details.
- Store traces and artifacts only inside `apps/tests/output/` (ignored by git).
- Keep test names product-readable so failures explain the broken journey.

## Commands

- `npm run test --workspace @travelsync/tests`
- `npm run test:e2e`
- Set `CI=1` so Playwright refuses to reuse a server already on port 4173 and starts its own. Without it, a reused server that is not in mock mode would call the API, and the check would block those requests.
- To keep the browser inside the repo: `PLAYWRIGHT_BROWSERS_PATH=0 npx --workspace @travelsync/tests playwright install chromium`, then run with `PLAYWRIGHT_BROWSERS_PATH=0`.
- JSON report: add `-- --reporter=list,json` and set `PLAYWRIGHT_JSON_OUTPUT_NAME=output/results.json` (relative to `apps/tests`).
