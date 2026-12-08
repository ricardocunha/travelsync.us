import { json, type ApiStub, type ApiStubs, type StubAnswer } from "../support/api-stubs";

/*
 * Stub data for the stubbed-API layer, in the Go API's field names and shapes
 * (apps/api/internal/models, apps/api/internal/service/search.go). Lists are [],
 * never null. None of these values occurs in the app's frontend-only data, so a
 * test that sees them knows the stub answered.
 *
 * A stub plan always has a valid timezone, a three-letter currency and valid
 * dates: the app crashes on anything else (see tests/known-bugs.spec.ts).
 */

export const PLAN_ID = 42;
export const CREATED_PLAN_ID = 43;
export const PLAN_NAME = "Stubbed Offsite";

type Json = Record<string, unknown>;

export function stubPlan(overrides: Json = {}): Json {
  return {
    id: PLAN_ID,
    organization_id: 1,
    created_by_user_id: 1,
    name: PLAN_NAME,
    description: "Plan served by a test stub.",
    event_start: "2026-05-04T14:00:00Z",
    event_end: "2026-05-08T20:00:00Z",
    event_timezone: "UTC",
    arrival_buffer_hours: 12,
    departure_buffer_hours: 4,
    max_budget_per_person: 1500,
    currency: "USD",
    cabin_class: "ECONOMY",
    search_mode: "strict",
    status: "draft",
    chosen_destination_id: null,
    region_filter_ids: [91],
    created_at: "2026-04-20T10:00:00Z",
    updated_at: "2026-04-20T10:00:00Z",
    ...overrides,
  };
}

export function stubParticipant(overrides: Json = {}): Json {
  return {
    id: 701,
    plan_id: PLAN_ID,
    user_id: null,
    guest_name: "Priya",
    guest_email: "",
    departure_city: "Lisbon",
    departure_airport_id: 9001,
    departure_country_id: null,
    status: "pending",
    added_at: "2026-04-20T10:05:00Z",
    ...overrides,
  };
}

export const PRIYA = stubParticipant();
export const TOMAS = stubParticipant({
  id: 702,
  guest_name: "Tomas",
  departure_city: "Denver",
  departure_airport_id: 9002,
});

export const REGIONS = [
  { id: 91, name: "Stub Region North" },
  { id: 92, name: "Stub Region South" },
];

export const COUNTRIES = [
  { id: 81, name: "Stubland", iso_code: "SL", alt_code: "STL" },
  { id: 82, name: "Testonia", iso_code: "TS", alt_code: "TSN" },
];

export const STUB_FIELD_AIRPORT_ID = 9003;

export const STUB_FIELD = {
  id: STUB_FIELD_AIRPORT_ID,
  name: "Stub Field",
  city: "Quito",
  country_id: 81,
  iata_code: "QQQ",
  icao_code: "SQQQ",
  latitude: -0.12,
  longitude: -78.36,
  altitude: 2400,
  timezone_offset: -5,
  timezone_code: "America/Guayaquil",
  type: "airport",
};

/** The airport Priya flies from in every destination detail. */
const PRIYA_AIRPORT_CODE = "SLS";

type StubDestination = {
  id: number;
  name: string;
  rank: number;
  regionId: number;
  airportCode: string;
  totalCost: number;
  totalFlightHours: number;
};

/** Ranked results 1 to 4. Each has its own total cost, hours and route. */
export const DESTINATIONS: StubDestination[] = [
  { id: 501, name: "Lisbon", rank: 1, regionId: 91, airportCode: "LIS", totalCost: 2140, totalFlightHours: 18.5 },
  { id: 502, name: "Bogota", rank: 2, regionId: 92, airportCode: "BOG", totalCost: 2380, totalFlightHours: 21 },
  { id: 503, name: "Denver", rank: 3, regionId: 91, airportCode: "DEN", totalCost: 2620, totalFlightHours: 23.5 },
  { id: 504, name: "Lima", rank: 4, regionId: 92, airportCode: "LIM", totalCost: 2860, totalFlightHours: 26 },
];

export const [LISBON, BOGOTA] = DESTINATIONS;

/** The detail panel's totals line, as the page prints it for USD. */
export function totalsLine(destination: StubDestination) {
  return `$${destination.totalCost.toLocaleString("en-US")} total · ${destination.totalFlightHours.toFixed(1)}h total hours`;
}

/** The route text of the destination's one flight, as the page prints it. */
export function routeText(destination: StubDestination) {
  return `${PRIYA_AIRPORT_CODE} → ${destination.airportCode}`;
}

function destinationResult(destination: StubDestination, planId: number): Json {
  return {
    result: {
      id: planId * 100 + destination.rank,
      plan_id: planId,
      destination_id: destination.id,
      total_outbound_cost: destination.totalCost * 0.5,
      total_return_cost: destination.totalCost * 0.5,
      total_cost: destination.totalCost,
      avg_cost_per_person: destination.totalCost / 2,
      total_flight_hours: destination.totalFlightHours,
      avg_flight_hours: destination.totalFlightHours / 2,
      max_flight_hours: 8 + destination.rank,
      min_flight_hours: 3 + destination.rank,
      arrival_spread_hours: 1 + destination.rank,
      departure_spread_hours: 2 + destination.rank,
      rank_by_cost: destination.rank,
      rank_by_time: destination.rank,
      rank_by_balance: destination.rank,
      overall_rank: destination.rank,
      ai_summary: "",
      searched_at: "2026-04-21T09:00:00Z",
    },
    destination: {
      id: destination.id,
      name: destination.name,
      country_id: 81,
      region_id: destination.regionId,
      latitude: 0,
      longitude: 0,
      timezone: "UTC",
      is_active: true,
    },
  };
}

export function destinationResults(planId = PLAN_ID): Json[] {
  return DESTINATIONS.map((destination) => destinationResult(destination, planId));
}

export function destinationDetail(destination: StubDestination, planId = PLAN_ID): Json {
  const result = destinationResult(destination, planId);
  return {
    result,
    flights: [
      {
        flight: {
          id: planId * 1000 + destination.rank,
          plan_id: planId,
          plan_destination_id: (result.result as Json).id,
          participant_id: PRIYA.id,
          direction: "outbound",
          origin_airport: PRIYA_AIRPORT_CODE,
          dest_airport: destination.airportCode,
          departure_time: "2026-05-03T08:00:00Z",
          arrival_time: "2026-05-03T14:00:00Z",
          duration_minutes: 360,
          stops: 0,
          segments: [],
          price: 520,
          currency: "USD",
          main_carrier: "Stub Air",
          carrier_code: "SA",
          is_selected: true,
          filter_type: "recommended",
          amadeus_offer_id: `stub-${destination.id}`,
          searched_at: "2026-04-21T09:00:00Z",
        },
        participant: PRIYA,
        display_name: "Priya",
        departure_tag: `Lisbon · ${PRIYA_AIRPORT_CODE}`,
      },
    ],
  };
}

export function searchStatus(overrides: Json = {}): Json {
  return {
    plan_id: PLAN_ID,
    status: "draft",
    destinations: 0,
    participants: 2,
    ...overrides,
  };
}

export const COMPLETED_SEARCH = searchStatus({
  status: "reviewed",
  started_at: "2026-04-21T08:59:00Z",
  completed_at: "2026-04-21T09:00:00Z",
  destinations: 4,
});

/** Wizard reference data: regions and countries. */
export async function stubReferenceData(api: ApiStubs) {
  return {
    regions: await api.stub("GET", "/regions", json(REGIONS)),
    countries: await api.stub("GET", "/countries", json(COUNTRIES)),
  };
}

type PlanDetailOptions = {
  plan?: Json;
  /** Answer for GET /plans/:id; default: the plan. */
  planAnswer?: StubAnswer;
  participants?: Json[];
  /** true: the four ranked results and their details. Default: no results. */
  withResults?: boolean;
  /** Answer for GET /plans/:id/destinations; default from withResults. */
  resultsAnswer?: StubAnswer;
};

/**
 * Every GET the plan detail page makes on load: the plan, its participants,
 * regions, countries, search status, ranked results and (with results) the
 * detail of each destination. Override one call by registering another stub
 * for it later: the later stub runs first.
 */
export async function stubPlanDetail(api: ApiStubs, options: PlanDetailOptions = {}) {
  const plan = options.plan ?? stubPlan();
  const planId = Number(plan.id);
  const withResults = options.withResults ?? false;

  const stubs: Record<string, ApiStub> = {
    plan: await api.stub("GET", `/plans/${planId}`, options.planAnswer ?? json(plan)),
    participants: await api.stub("GET", `/plans/${planId}/participants`, json(options.participants ?? [PRIYA, TOMAS])),
    ...(await stubReferenceData(api)),
    status: await api.stub(
      "GET",
      `/plans/${planId}/search/status`,
      json(withResults ? { ...COMPLETED_SEARCH, plan_id: planId } : searchStatus({ plan_id: planId })),
    ),
    results: await api.stub(
      "GET",
      `/plans/${planId}/destinations`,
      options.resultsAnswer ?? json(withResults ? destinationResults(planId) : []),
    ),
  };

  for (const destination of DESTINATIONS) {
    stubs[`detail-${destination.id}`] = await api.stub(
      "GET",
      `/plans/${planId}/destinations/${destination.id}`,
      json(destinationDetail(destination, planId)),
    );
  }

  return stubs;
}
