# Tests Workspace Guide

## Scope

`apps/tests` owns browser-level validation for Travel Sync.

Current responsibilities:

- Playwright coverage of every route of the React app in `apps/web`
- end-to-end journey checks for plan creation, participants, destination search and comparison
- loading, empty and error states of every screen against a stubbed API
- a shared UI-failure check that every browser test runs under
- stable browser artifacts under `apps/tests/output/playwright`

This workspace should not own:

- component unit tests
- backend unit tests
- frontend build configuration

## Current Setup

The browser tests have two layers. No test reaches the Go API or a database.

| Layer | Web server (started by Playwright) | What answers the app's data calls | Spec files |
|---|---|---|---|
| Mock mode | port 4173, root `dev:web:test` script, `VITE_ENABLE_MOCK=true` | the app itself, from data held in browser memory | `tests/*.spec.ts` |
| Stubbed API | port 4174, Vite for `@travelsync/web` with `VITE_ENABLE_MOCK=false`, `VITE_API_BASE_URL=http://127.0.0.1:4174/api/v1`, `VITE_ORGANIZATION_ID=1` | the test's stubs, in the browser (`tests/support/api-stubs.ts`) | `tests/stubbed/**/*.spec.ts` |

- Both servers are defined in `playwright.config.ts` (`webServer` array). The stubbed-API server's command and environment live only there, not in a root script: run by hand without that environment, the app would call the API on its default base, `http://127.0.0.1:9081/api/v1`.
- The stubbed-API server is never reused (`reuseExistingServer: false`, also without `CI=1`): a server someone else started on 4174 could have any API base. The mock-mode server is reused only without `CI=1`.
- The stubbed-API layer's API base is the app's own origin. A request no stub answers is aborted in the browser; if one ever slipped through, it would reach the Vite server on 4174 (which answers `index.html`), never an API.
- Four projects:
  - `chromium`: Desktop Chrome, mock mode, `tests/*.spec.ts` (ignores `tests/stubbed/**`)
  - `mobile-chromium`: Pixel 7 (412 px wide), mock mode, same files. Below 640 px the header shows only the logo and "New Plan".
  - `chromium-stubbed`: Desktop Chrome, `baseURL` `http://127.0.0.1:4174`, only `tests/stubbed/**/*.spec.ts`
  - `mobile-chromium-stubbed`: Pixel 7, `baseURL` `http://127.0.0.1:4174`, only `tests/stubbed/**/*.spec.ts`
- All projects use `locale: "en-US"` and `timezoneId: "UTC"`.
- Mock-mode spec files in `tests/`:
  - `plans.spec.ts`: the original five journeys (landing page, wizard create, add participant, destination search, comparison)
  - `routes.spec.ts`: `/`, `/plans`, `/plans/new`, `/plans/:planId`, `/plans/abc`, `/plans/999` and the 404 page
  - `header.spec.ts`: header links; one test per viewport, each skipped on the other project
  - `wizard.spec.ts`: Back, Continue, step buttons, region filter, validation, participant staging and Remove, airport "no match"
  - `plan-detail.spec.ts`: "Save basics", route switching, comparison picks
  - `known-bugs.spec.ts`: expected-fail tests for known bugs
  - `ui-failure-check.spec.ts`: probes that prove the UI-failure check catches each kind of failure
- Stubbed-API spec files in `tests/stubbed/`:
  - `plans-list.spec.ts`: `/plans` loading, empty, error, timeout, and "Source: API"
  - `plan-detail.spec.ts`: `/plans/42` first load, ranked results, route detail, comparison (including the fourth pick), "Save basics", "Add participant", "Run destination search"
  - `wizard.spec.ts`: `/plans/new` reference data (error and timeout), create, create with a participant, create error, airport search
  - `known-bugs.spec.ts`: expected-fail tests for bugs that only show against an API
  - `probes.spec.ts`: probes for the `timeout` allowance and for the catch-all
  - `stub-data.ts`: stub data in the Go API's field names and shapes, and `stubPlanDetail`, which stubs every GET the plan detail page makes
- `tests/support/ui-failure-check.ts`: the shared check.
- `tests/support/api-stubs.ts`: the stub helper for the stubbed-API layer.

## The UI-failure check

Every mock-mode spec file imports `test` and `expect` from `./support/ui-failure-check`, never from `@playwright/test`. Stubbed-API spec files import them from `../support/api-stubs`, whose `test` extends the check's `test`. An automatic fixture watches the page and, when the test body ends (also when it passed), fails the test with one message listing every record. Each record starts with one of these labels:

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

A request the check blocks is reported once as `blocked request`, not also as `failed request`. Chromium still logs its own "Failed to load resource: net::ERR_FAILED" line for it, which is recorded as `console.error`. An unstubbed API request, which the stub helper's catch-all aborts, is on the app origin: it is recorded as `blocked request` and also as `failed request` and `console.error`.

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

Two kinds:

- `{ kind: "status", status, url }` covers only responses with exactly that status whose URL matches (a substring or a `RegExp`), plus Chromium's console line for them ("Failed to load resource: the server responded with a status of 500", matched on the line's source URL).
- `{ kind: "timeout", url }` covers only requests on a matching URL that failed with `net::ERR_TIMED_OUT` (`TIMED_OUT_REQUEST_ERROR`), which is what a test gets from `route.abort("timedout")`, plus Chromium's console line "Failed to load resource: net::ERR_TIMED_OUT" for them. It covers no other network failure and no status.

Both cover any number of matches. Neither covers a page error, another console line, a blocked request or a stuck text.

- An allowance that matches nothing fails the test (`unused allowance`).
- For an API URL use a `RegExp` anchored to the path: the substring `/api/v1/plans` also matches `/api/v1/plans/42/participants`. `apiPath("/plans")` from the stub helper builds one.
- `uiFailures.allowNotFoundScreen()` lets a test end on the "Page not found" screen.

### Helpers

- `recordUiFailure(page, label, detail)`: add a record from a helper.
- `uiFailureRecords(page)` or `uiFailures.records()`: the records so far.
- `expectNoUiFailures(page)`: run the check now, mid-test (waits up to `STUCK_LIMIT_MS` for stuck texts).
- `waitForOutcome(page, locator)`: wait until the locator is visible or a failure was recorded.
- A route a test registers with `page.route` runs before the check's own route, so test stubs win.

## Stubbed API layer

The app runs with its HTTP client on (`VITE_ENABLE_MOCK=false`) and its API base on its own origin. Every request below `/api/v1/` is answered in the browser.

```ts
import { apiError, apiPath, expect, json, test, timedOut } from "../support/api-stubs";

test("shows the error state", async ({ page, api, uiFailures }) => {
  uiFailures.allow({ kind: "status", status: 500, url: apiPath("/plans") });
  await api.stub("GET", "/plans", apiError(500, "stub: plans store is down"));
  await page.goto("/plans");
  // ...
});
```

- **Catch-all.** The automatic `api` fixture registers one page route for every app-origin request whose path starts with `/api/v1/`, before the test body. It records `blocked request` with the detail `unstubbed API request: <METHOD> <URL>` and aborts the request, so the test fails. The fixture registers no stub of its own: a test that stubs nothing and opens `/plans` fails.
- **Stubs.** `await api.stub(method, path, answer, options)` answers that method on the exact path below `/api/v1` (`"/plans"` does not match `/plans/42/participants`), and only the query values named in `options.query`. A request with another method falls through to earlier stubs and then to the catch-all. A stub registered later runs first, so a test can override one call of `stubPlanDetail`.
- **Answers.**
  - `json(body, status = 200)`: a JSON body, or a function of the request. Create calls answer 201, the others 200, as the API does.
  - `apiError(status, message, code)`: an error in the API's shape, `{"error":"<code>","message":"<text>"}` (`apps/api/internal/handler/response.go`). Never the client's `{"error":{...}}` shape.
  - `timedOut()`: the request ends as timed out (`route.abort("timedout")`). Declare a `timeout` allowance for it.
  - `{ hold: true }`: every matching request waits until `stub.release()`. Release inside the test body; a request still held when the test ends stays unanswered.
- **Requests.** `stub.requests()` lists what the stub received (method, URL, parsed JSON body, and `order` among all stubbed requests of the test); `stub.count()` and `stub.waitForRequests(n)` help with holds.
- **API base.** `api.base` is `<origin>/api/v1`, taken from the project's `baseURL`. No file under `tests/` names a port or a `VITE_` variable.
- **Stub data** (`tests/stubbed/stub-data.ts`) uses the Go API's field names and shapes; lists are `[]`, never `null`. A stub plan always has a valid timezone, a three-letter currency and valid dates, or the known crashes fire.
- **Call counts.** React `StrictMode` sends every on-load GET twice, and the plan detail load has no cancel. Airport search sends one request per change of the city and tries once more after 350 ms. Stubs answer any number of calls; assert only the count of a POST or PUT one click sends.
- **Error wording.** Screens that print the API's message show "Request failed" today (error-body bug below). Normal tests of those states accept either "Request failed" or the stub's message, so they pass before and after a fix.
- `page.goto` is fine in this layer: the stub state lives in the test, not in the page.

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

Known bugs against the stubbed API (`stubbed/known-bugs.spec.ts`):

- a plans response that never arrives: the client sets no time limit, so `stuck text` "Loading plans..."
- error body: the client reads `payload.error?.message`, the API sends `message` at the top level, so every API error shows "Request failed" instead of the API's message
- "Run destination search" with a failing first destination detail: "Destination search completed." overwrites "Destination detail could not be loaded."
- a failing route detail keeps the previous destination's totals and routes under the new destination's name
- wizard create with a failing participant add: "Create Plan" is offered again and a second click creates a duplicate plan

The probes in `ui-failure-check.spec.ts` and `stubbed/probes.spec.ts` use the same pattern, with one more step: a probe that waits for a record calls `test.fail()` only after the record appears. If the check stops recording that failure, the wait times out before `test.fail()` and the probe turns red.

Assert only what the bug breaks. Don't wait for the success message or page that one particular fix would show: a fix that rejects the input instead must also make the test pass.

Exceptions, each waiting for one particular outcome on purpose:

- the two-letter currency test (`known-bugs.spec.ts`) waits for the new plan's heading, so a fix that rejects "US" in the wizard does not make it pass;
- the error-body test (`stubbed/known-bugs.spec.ts`) waits for the API's exact message, and the "Run destination search" test for the exact text "Destination detail could not be loaded."; a fix that shows other wording does not make them pass.

When such a fix lands, change the test to the fixed behaviour and remove `test.fail()`.

## Local Rules

- Use role, label and text locators. No `getByTestId`, CSS-class, id or XPath selectors.
- Labels include their hint text ("Guest email" carries "Optional"; "Departure airport" carries "Searching...", "No matches yet" or "N option(s) found"). Use `exact: true` for names that collide, such as header "New Plan" and "Create new plan".
- Mock data lives in page memory: in mock-mode specs, `page.goto` or a reload drops created plans and participants. After creating something, move by clicking links.
- Keep tests focused on real user journeys, not implementation details.
- Store traces and artifacts only inside `apps/tests/output/` (ignored by git).
- Keep test names product-readable so failures explain the broken journey.

## Commands

- `npm run test --workspace @travelsync/tests`
- `npm run test:e2e`: starts both web servers (4173 and 4174) and runs all four projects.
- One layer only: add `-- --project=chromium --project=mobile-chromium` (mock mode) or `-- --project=chromium-stubbed --project=mobile-chromium-stubbed` (stubbed API). Playwright still starts both servers.
- Set `CI=1` so Playwright refuses to reuse a server already on port 4173 and starts its own. Without it, a reused server that is not in mock mode would call the API, and the check would block those requests. Port 4174 must be free in every run: its server is never reused.
- To keep the browser inside the repo: `PLAYWRIGHT_BROWSERS_PATH=0 npx --workspace @travelsync/tests playwright install chromium`, then run with `PLAYWRIGHT_BROWSERS_PATH=0`.
- JSON report: add `-- --reporter=list,json` and set `PLAYWRIGHT_JSON_OUTPUT_NAME=output/results.json` (relative to `apps/tests`).
