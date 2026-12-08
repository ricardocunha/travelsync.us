import type { Request, Route } from "@playwright/test";

import { expect, recordUiFailure, test as checkTest } from "./ui-failure-check";

/**
 * Stub helper for the stubbed-API layer (`tests/stubbed/**`).
 *
 * The web app runs with its HTTP client on and its API base on the app's own
 * origin. Every request it makes below `/api/v1/` is answered here, in the
 * browser, by a stub the test registered, or aborted by the catch-all and
 * recorded as an unstubbed API request. No request reaches a server.
 *
 * Stubbed specs import `test` and `expect` from this module. `test` is the
 * UI-failure check's `test` with one more automatic fixture, `api`.
 * See apps/tests/AGENTS.md, "Stubbed API layer".
 */

/** The API path prefix the web client puts after the app origin. */
export const API_PATH_PREFIX = "/api/v1";

/** Marker at the start of the detail of every catch-all record. */
export const UNSTUBBED_REQUEST_MARKER = "unstubbed API request";

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

/** A request a stub answered (or is holding). */
export type StubbedRequest = {
  method: string;
  url: string;
  /** The parsed JSON body, or null when the request has none. */
  body: unknown;
  /** Order among all requests the stubs of this test received, from 1. */
  order: number;
};

/**
 * What a stub sends back.
 * - `json`: a JSON body (or a function of the request) with a status, 200 by default.
 * - `error`: an error body in the Go API's shape, `{"error":"<code>","message":"<text>"}`.
 * - `timeout`: the request ends as timed out (`route.abort("timedout")`).
 */
export type StubAnswer =
  | { kind: "json"; status: number; body: unknown | ((request: StubbedRequest) => unknown) }
  | { kind: "error"; status: number; code: string; message: string }
  | { kind: "timeout" };

export function json(body: unknown | ((request: StubbedRequest) => unknown), status = 200): StubAnswer {
  return { kind: "json", status, body };
}

/** An error in the Go API's shape (apps/api/internal/handler/response.go). */
export function apiError(status = 500, message = "stub: internal error", code = "internal_error"): StubAnswer {
  return { kind: "error", status, code, message };
}

export function timedOut(): StubAnswer {
  return { kind: "timeout" };
}

export type StubOptions = {
  /** Query parameters the request must carry with exactly these values. */
  query?: Record<string, string>;
  /** Hold every matching request until `release()` is called. */
  hold?: boolean;
};

export type ApiStub = {
  /** The requests this stub received so far, held ones included. */
  requests(): StubbedRequest[];
  count(): number;
  /** Wait until this stub has received at least `count` requests. */
  waitForRequests(count?: number): Promise<void>;
  /** Answer the held requests now, and later ones at once. No-op for a stub that does not hold. */
  release(): void;
};

export type ApiStubs = {
  /** `<app origin>/api/v1`, the API base the app was built with. */
  readonly base: string;
  /**
   * Answer `method` + the exact `path` below `/api/v1` (for example "/plans/42").
   * Registered after the catch-all, so it runs first. A request with another
   * method falls through to earlier stubs and then to the catch-all.
   */
  stub(method: HttpMethod, path: string, answer: StubAnswer, options?: StubOptions): Promise<ApiStub>;
};

/**
 * A URL pattern for an allowance, anchored to one API path:
 * `apiPath("/plans")` matches `/api/v1/plans?org_id=1` but not `/api/v1/plans/42`.
 */
export function apiPath(path: string): RegExp {
  const escaped = `${API_PATH_PREFIX}${path}`.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return new RegExp(`${escaped}(\\?[^#]*)?$`);
}

function parseBody(request: Request): unknown {
  const raw = request.postData();
  if (raw === null || raw === "") {
    return null;
  }
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function matchesQuery(url: URL, query: Record<string, string> | undefined) {
  if (!query) {
    return true;
  }
  return Object.entries(query).every(([key, value]) => url.searchParams.get(key) === value);
}

async function sendAnswer(route: Route, answer: StubAnswer, request: StubbedRequest) {
  if (answer.kind === "timeout") {
    await route.abort("timedout");
    return;
  }

  const body =
    answer.kind === "error"
      ? { error: answer.code, message: answer.message }
      : typeof answer.body === "function"
        ? (answer.body as (request: StubbedRequest) => unknown)(request)
        : answer.body;

  await route.fulfill({
    status: answer.status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

export const test = checkTest.extend<{ api: ApiStubs }>({
  api: [
    async ({ page, baseURL, uiFailures }, use) => {
      void uiFailures; // set up the UI-failure check first, so records can be added
      if (!baseURL) {
        throw new Error("The stub helper needs the project's baseURL to know the app origin.");
      }

      const appOrigin = new URL(baseURL).origin;
      const base = `${appOrigin}${API_PATH_PREFIX}`;
      let received = 0;
      const dropHeld: Array<() => void> = [];

      // Catch-all, registered before any stub: page routes registered later run first.
      await page.route(
        (url) => url.origin === appOrigin && url.pathname.startsWith(`${API_PATH_PREFIX}/`),
        async (route) => {
          const request = route.request();
          recordUiFailure(page, "blocked request", `${UNSTUBBED_REQUEST_MARKER}: ${request.method()} ${request.url()}`);
          await route.abort();
        },
      );

      const stubs: ApiStubs = {
        base,
        async stub(method, path, answer, options = {}) {
          const pathname = `${API_PATH_PREFIX}${path}`;
          const seen: StubbedRequest[] = [];
          let released = !options.hold;
          let dropped = false;
          const waiting: Array<() => void> = [];

          const release = () => {
            released = true;
            waiting.splice(0).forEach((resume) => resume());
          };
          dropHeld.push(() => {
            if (!released) {
              dropped = true;
              release();
            }
          });

          await page.route(
            (url) => url.origin === appOrigin && url.pathname === pathname && matchesQuery(url, options.query),
            async (route) => {
              const request = route.request();
              if (request.method() !== method) {
                await route.fallback();
                return;
              }

              received += 1;
              const stubbed: StubbedRequest = {
                method: request.method(),
                url: request.url(),
                body: parseBody(request),
                order: received,
              };
              seen.push(stubbed);

              if (!released) {
                await new Promise<void>((resume) => waiting.push(resume));
              }
              if (dropped) {
                // The test ended with this request still held: leave it pending.
                return;
              }
              await sendAnswer(route, answer, stubbed);
            },
          );

          return {
            requests: () => [...seen],
            count: () => seen.length,
            async waitForRequests(count = 1) {
              await expect
                .poll(() => seen.length, { message: `${method} ${pathname} was not requested ${count} time(s)` })
                .toBeGreaterThanOrEqual(count);
            },
            release,
          };
        },
      };

      await use(stubs);

      // A response held to the end stays unanswered, so the page keeps its state for the check.
      dropHeld.forEach((drop) => drop());
    },
    { auto: true },
  ],
});

export { expect };
export { expectNoUiFailures, uiFailureRecords, waitForOutcome } from "./ui-failure-check";
export type { Page, UiFailureLabel } from "./ui-failure-check";
