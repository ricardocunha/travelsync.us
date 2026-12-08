import {
  expect,
  test as base,
  type ConsoleMessage,
  type Locator,
  type Page,
  type Request,
  type Response,
  type Route,
} from "@playwright/test";

/**
 * Shared UI-failure check.
 *
 * Every spec file imports `test` and `expect` from this module. An automatic
 * fixture watches the page while the test runs and, when the test body ends
 * (also when it passed), fails the test with one message that lists every
 * UI failure it saw. See apps/tests/AGENTS.md for the rules.
 *
 * The module knows nothing about the app server it runs against: the app
 * origin comes from the project's `baseURL` at run time.
 */

/** How long a stuck text may stay visible after the test body ended. */
export const STUCK_LIMIT_MS = 5000;

/** In-progress labels that must not stay on screen. Matched exactly. */
export const STUCK_TEXTS = [
  "Loading plans...",
  "Loading plan...",
  "Loading routes...",
  "Loading route stats...",
  "Creating...",
  "Saving...",
  "Running...",
  "Searching...",
] as const;

/**
 * Exemption 1: the Google Fonts stylesheet imported by the app's CSS.
 * It is answered in the browser with an empty stylesheet so runs need no
 * internet. An empty stylesheet asks for no font files.
 */
export const GOOGLE_FONTS_STYLESHEET_ORIGIN = "https://fonts.googleapis.com";

/** Header set on the stubbed Google Fonts response, so tests can prove the stub answered. */
export const GOOGLE_FONTS_STUB_HEADER = "x-ui-failure-check";
export const GOOGLE_FONTS_STUB_HEADER_VALUE = "google-fonts-stub";

/**
 * Exemption 2: the browser reports this error for requests it cancels itself,
 * for example when the page navigates away. It is not an app failure.
 */
export const BROWSER_CANCELLED_REQUEST_ERROR = "net::ERR_ABORTED";

/**
 * The error Chromium reports for a request a test ends as timed out
 * (`route.abort("timedout")`). Only a `timeout` allowance covers it; without
 * one it is a `failed request` like any other.
 */
export const TIMED_OUT_REQUEST_ERROR = "net::ERR_TIMED_OUT";

export type UiFailureLabel =
  | "page error"
  | "console.error"
  | "blocked request"
  | "failed request"
  | "unexpected status"
  | "not-found screen"
  | "stuck text"
  | "unused allowance";

export type UiFailureRecord = {
  label: UiFailureLabel;
  detail: string;
};

/** A URL pattern: a substring of the full URL, or a regular expression. */
export type UrlPattern = string | RegExp;

/**
 * Something a test expects to happen and does not want reported.
 * - "status": a response with exactly that status on the URL pattern.
 * - "timeout": a request on the URL pattern that failed with TIMED_OUT_REQUEST_ERROR.
 */
export type UiFailureAllowance =
  | {
      kind: "status";
      status: number;
      url: UrlPattern;
    }
  | { kind: "timeout"; url: UrlPattern };

export type UiFailureCheck = {
  /** Allow one named status (or a timed-out request) for a URL pattern, and Chromium's console line for it. */
  allow(allowance: UiFailureAllowance): void;
  /** This test expects the "Page not found" screen at its end. */
  allowNotFoundScreen(): void;
  /** Add a record, for helpers that detect a failure the check cannot see. */
  record(label: UiFailureLabel, detail: string): void;
  /** The records found so far (without the end-of-test checks). */
  records(): UiFailureRecord[];
};

type ObservedResponse = { status: number; method: string; url: string };
type ObservedConsoleError = { text: string; sourceUrl: string };
type ObservedFailedRequest = { method: string; url: string; errorText: string };

type CheckState = {
  appOrigin: string;
  allowances: UiFailureAllowance[];
  notFoundScreenAllowed: boolean;
  direct: UiFailureRecord[];
  responses: ObservedResponse[];
  consoleErrors: ObservedConsoleError[];
  failedRequests: ObservedFailedRequest[];
  blockedRequests: WeakSet<Request>;
};

const statesByPage = new WeakMap<Page, CheckState>();

// Chromium logs this line for every response with status >= 400.
const CHROMIUM_STATUS_LINE = /^Failed to load resource: the server responded with a status of (\d+)/;

// Chromium logs this line for a request that failed with TIMED_OUT_REQUEST_ERROR.
const CHROMIUM_TIMED_OUT_LINE = `Failed to load resource: ${TIMED_OUT_REQUEST_ERROR}`;

function stateFor(page: Page): CheckState {
  const state = statesByPage.get(page);
  if (!state) {
    throw new Error("The UI-failure check is not attached to this page. Import test from support/ui-failure-check.");
  }
  return state;
}

function matchesUrl(pattern: UrlPattern, url: string) {
  return typeof pattern === "string" ? url.includes(pattern) : pattern.test(url);
}

function describePattern(pattern: UrlPattern) {
  return typeof pattern === "string" ? `"${pattern}"` : String(pattern);
}

function isHttpUrl(url: URL) {
  return url.protocol === "http:" || url.protocol === "https:";
}

function coversResponse(allowance: UiFailureAllowance, response: ObservedResponse) {
  return allowance.kind === "status" && allowance.status === response.status && matchesUrl(allowance.url, response.url);
}

function coversFailedRequest(allowance: UiFailureAllowance, request: ObservedFailedRequest) {
  return (
    allowance.kind === "timeout" &&
    request.errorText === TIMED_OUT_REQUEST_ERROR &&
    matchesUrl(allowance.url, request.url)
  );
}

function coversConsoleLine(allowance: UiFailureAllowance, line: ObservedConsoleError) {
  if (allowance.kind === "timeout") {
    return line.text === CHROMIUM_TIMED_OUT_LINE && line.sourceUrl !== "" && matchesUrl(allowance.url, line.sourceUrl);
  }

  const match = CHROMIUM_STATUS_LINE.exec(line.text);
  return (
    allowance.kind === "status" &&
    match !== null &&
    Number(match[1]) === allowance.status &&
    line.sourceUrl !== "" &&
    matchesUrl(allowance.url, line.sourceUrl)
  );
}

/** Records from events seen so far. End-of-test checks are added by `finalRecords`. */
function liveRecords(state: CheckState): UiFailureRecord[] {
  const records: UiFailureRecord[] = [...state.direct];

  for (const line of state.consoleErrors) {
    if (!state.allowances.some((allowance) => coversConsoleLine(allowance, line))) {
      records.push({
        label: "console.error",
        detail: line.sourceUrl ? `${line.text} (${line.sourceUrl})` : line.text,
      });
    }
  }

  for (const request of state.failedRequests) {
    if (!state.allowances.some((allowance) => coversFailedRequest(allowance, request))) {
      records.push({ label: "failed request", detail: `${request.method} ${request.url} ${request.errorText}` });
    }
  }

  for (const response of state.responses) {
    if (response.status >= 400 && !state.allowances.some((allowance) => coversResponse(allowance, response))) {
      records.push({
        label: "unexpected status",
        detail: `${response.status} ${response.method} ${response.url}`,
      });
    }
  }

  return records;
}

async function visibleStuckTexts(page: Page) {
  const visible: string[] = [];
  for (const text of STUCK_TEXTS) {
    if ((await page.getByText(text, { exact: true }).filter({ visible: true }).count()) > 0) {
      visible.push(text);
    }
  }
  return visible;
}

/** Records for the page state: the not-found screen and stuck texts. */
async function screenRecords(page: Page, state: CheckState): Promise<UiFailureRecord[]> {
  if (page.isClosed()) {
    return [];
  }

  const records: UiFailureRecord[] = [];

  if (
    !state.notFoundScreenAllowed &&
    (await page.getByRole("heading", { name: "Page not found", exact: true }).isVisible())
  ) {
    records.push({ label: "not-found screen", detail: `"Page not found" is visible at ${page.url()}` });
  }

  const deadline = Date.now() + STUCK_LIMIT_MS;
  let stuck = await visibleStuckTexts(page);
  while (stuck.length > 0 && Date.now() < deadline) {
    await page.waitForTimeout(100);
    stuck = await visibleStuckTexts(page);
  }
  for (const text of stuck) {
    records.push({ label: "stuck text", detail: `"${text}" is still visible after waiting ${STUCK_LIMIT_MS} ms` });
  }

  return records;
}

function unusedAllowanceRecords(state: CheckState): UiFailureRecord[] {
  return state.allowances
    .filter((allowance) =>
      allowance.kind === "timeout"
        ? !state.failedRequests.some((request) => coversFailedRequest(allowance, request))
        : !state.responses.some((response) => coversResponse(allowance, response)),
    )
    .map((allowance) => ({
      label: "unused allowance" as const,
      detail:
        allowance.kind === "timeout"
          ? `timeout for ${describePattern(allowance.url)} matched no timed-out request`
          : `status ${allowance.status} for ${describePattern(allowance.url)} matched no response`,
    }));
}

function failureMessage(records: UiFailureRecord[]) {
  return [
    `UI-failure check found ${records.length} problem(s):`,
    ...records.map((record) => `- ${record.label}: ${record.detail}`),
  ].join("\n");
}

function attach(page: Page, state: CheckState) {
  page.on("pageerror", (error) => {
    state.direct.push({ label: "page error", detail: `${error.name}: ${error.message}` });
  });

  page.on("console", (message: ConsoleMessage) => {
    if (message.type() === "error") {
      state.consoleErrors.push({ text: message.text(), sourceUrl: message.location().url ?? "" });
    }
  });

  page.on("response", (response: Response) => {
    state.responses.push({
      status: response.status(),
      method: response.request().method(),
      url: response.url(),
    });
  });

  page.on("requestfailed", (request: Request) => {
    const errorText = request.failure()?.errorText ?? "unknown error";
    if (state.blockedRequests.has(request) || errorText === BROWSER_CANCELLED_REQUEST_ERROR) {
      return;
    }
    state.failedRequests.push({ method: request.method(), url: request.url(), errorText });
  });
}

/** Add a record to the check of the test that owns `page`. */
export function recordUiFailure(page: Page, label: UiFailureLabel, detail: string) {
  stateFor(page).direct.push({ label, detail });
}

/** The records found so far for `page`, without the end-of-test checks. */
export function uiFailureRecords(page: Page): UiFailureRecord[] {
  return liveRecords(stateFor(page));
}

/**
 * Run the check now, in the middle of a test: every record so far plus the
 * not-found screen and stuck texts (waiting up to STUCK_LIMIT_MS for them to go).
 * Unused allowances are judged only when the test ends.
 */
export async function expectNoUiFailures(page: Page) {
  const state = stateFor(page);
  const records = [...(await screenRecords(page, state)), ...liveRecords(state)];
  if (records.length > 0) {
    throw new Error(failureMessage(records));
  }
}

/** Wait until `outcome` is visible or the check has recorded a failure, whichever comes first. */
export async function waitForOutcome(page: Page, outcome: Locator, timeout = 10_000) {
  await expect
    .poll(async () => uiFailureRecords(page).length > 0 || (await outcome.first().isVisible()), {
      message: "neither the expected outcome nor a UI failure appeared",
      timeout,
    })
    .toBe(true);
}

export const test = base.extend<{ uiFailures: UiFailureCheck }>({
  uiFailures: [
    async ({ page, context, baseURL }, use, testInfo) => {
      if (!baseURL) {
        throw new Error("The UI-failure check needs the project's baseURL to know the app origin.");
      }

      const state: CheckState = {
        appOrigin: new URL(baseURL).origin,
        allowances: [],
        notFoundScreenAllowed: false,
        direct: [],
        responses: [],
        consoleErrors: [],
        failedRequests: [],
        blockedRequests: new WeakSet<Request>(),
      };
      statesByPage.set(page, state);
      attach(page, state);

      // Context-level route: a route a test registers on the page (or later on
      // the context) runs before this one, so test stubs always win.
      await context.route(
        (url) => isHttpUrl(url) && url.origin !== state.appOrigin,
        async (route: Route) => {
          const request = route.request();
          const url = new URL(request.url());

          if (url.origin === GOOGLE_FONTS_STYLESHEET_ORIGIN) {
            await route.fulfill({
              status: 200,
              contentType: "text/css",
              headers: { [GOOGLE_FONTS_STUB_HEADER]: GOOGLE_FONTS_STUB_HEADER_VALUE },
              body: "",
            });
            return;
          }

          state.blockedRequests.add(request);
          state.direct.push({ label: "blocked request", detail: `${request.method()} ${request.url()}` });
          await route.abort();
        },
      );

      await use({
        allow(allowance) {
          state.allowances.push(allowance);
        },
        allowNotFoundScreen() {
          state.notFoundScreenAllowed = true;
        },
        record(label, detail) {
          state.direct.push({ label, detail });
        },
        records() {
          return liveRecords(state);
        },
      });

      if (testInfo.status === "skipped") {
        return;
      }

      const records = [
        ...(await screenRecords(page, state)),
        ...liveRecords(state),
        ...unusedAllowanceRecords(state),
      ];
      if (records.length > 0) {
        throw new Error(failureMessage(records));
      }
    },
    { auto: true },
  ],
});

export { expect };
export type { Locator, Page } from "@playwright/test";
