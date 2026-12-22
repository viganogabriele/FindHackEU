/**
 * Baseline regression suite for LumaParser (lib/parsers/luma-parser.ts), the
 * only currently-enabled discovery source (see app/api/update/route.ts).
 *
 * These tests exercise ACTUAL behavior of the code as it stands on `main`
 * (see the tracking issue https://github.com/viganogabriele/HackTrack-EU/issues/2
 * and this test suite's own issue, #35). They never hit the network — the
 * global `fetch` is stubbed with fixed fixtures so results are deterministic.
 *
 * Some of these tests intentionally pin *known-broken* current behavior
 * (multilingual classification, pagination, city->country inference) rather
 * than the "correct" behavior a reader might expect. Each such test is
 * labelled "documents known gap" and points at the issue that owns the fix.
 * Per issue #35's constraints, this suite's job is coverage, not fixes — do
 * not "fix" production code to make these particular assertions flip green.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LumaParser } from "@/lib/parsers/luma-parser";

interface MockLumaEvent {
  name: string;
  start_at: string;
  end_at?: string;
  url: string;
  description?: string;
  geo_address_info?: {
    city?: string;
    country_code?: string;
    city_state?: string;
    region?: string;
  };
  location_type?: string;
  coordinate?: { latitude: number; longitude: number };
  geo_address_visibility?: string;
}

function buildLumaResponse(events: MockLumaEvent[]) {
  return { entries: events.map((event) => ({ event })), has_more: false };
}

/** Stubs global fetch so every Luma search returns `events`. */
function mockSearch(events: MockLumaEvent[]) {
  const fetchMock = vi.fn(async () => {
    return {
      ok: true,
      status: 200,
      json: async () => buildLumaResponse(events),
      text: async () => "",
    } as Response;
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

// Fixed clock so "future"/"past" fixtures never rot as real time passes.
const NOW = new Date("2025-06-15T00:00:00.000Z");
const FUTURE = "2025-07-01T10:00:00.000Z";
const PAST = "2025-01-01T10:00:00.000Z";

describe("LumaParser", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Case 1: a future Swiss event resolves country to CH.
  it("resolves a future Swiss event's geography to country CH", async () => {
    mockSearch([
      {
        name: "Zurich Builders Hackathon",
        start_at: FUTURE,
        end_at: FUTURE,
        url: "zurich-builders-hackathon",
        geo_address_info: { city: "Zurich", country_code: "ch" },
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].city).toBe("Zurich");
    expect(results[0].country_code).toBe("CH");
    expect(results[0].location_type).toBe("physical");
  });

  // Issue #21: Luma's own explicit `location_type` field (a real,
  // top-level field observed live on 2026-09-01, only ever "offline" in
  // practice) maps directly to this project's enum rather than being
  // inferred from resolved city/country.
  it("maps Luma's explicit location_type 'offline' to 'physical'", async () => {
    mockSearch([
      {
        name: "Explicit Offline Hackathon",
        start_at: FUTURE,
        url: "explicit-offline-hackathon",
        geo_address_info: { city: "Zurich", country_code: "ch" },
        location_type: "offline",
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].location_type).toBe("physical");
  });

  // Issue #21: an explicit "online" location_type is mapped directly, even
  // though it has never been observed live on this endpoint (see
  // luma-parser.ts's mapLocationType doc comment) - a defensive mapping,
  // not a guess.
  it("maps Luma's explicit location_type 'online' to 'online'", async () => {
    mockSearch([
      {
        name: "Explicit Online Hackathon",
        start_at: FUTURE,
        url: "explicit-online-hackathon",
        location_type: "online",
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].location_type).toBe("online");
  });

  it("does not infer physical location from an unknown location_type", async () => {
    mockSearch([
      {
        name: "Future Location Hackathon",
        start_at: FUTURE,
        url: "future-location-hackathon",
        location_type: "remote",
        geo_address_info: { city: "Berlin", country_code: "DE" },
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].location_type).toBe("tbd");
  });

  // Issue #21: no location_type field AND no resolved city/country must
  // fall back to "tbd" - never guessed as "online" without an explicit
  // signal.
  it("defaults location_type to 'tbd' when Luma gives no location signal at all", async () => {
    mockSearch([
      {
        name: "No Location Signal Hackathon",
        start_at: FUTURE,
        url: "no-location-signal-hackathon",
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].city).toBeUndefined();
    expect(results[0].country_code).toBeUndefined();
    expect(results[0].location_type).toBe("tbd");
  });

  // Case 2: a genuinely non-English-titled hackathon.
  //
  // Updated after issue #7's fix landed: classification now goes through
  // the multilingual, score-based classifier in
  // lib/classification/hackathon-classifier.ts, which recognizes French
  // competition ("compétition"/"concours") and technical
  // ("développeurs"/"programmation") vocabulary. This title used to be
  // silently dropped by the old English-only regex chain; it is now
  // correctly accepted.
  it("classifies a French-titled hackathon with no English keywords as a hackathon", async () => {
    mockSearch([
      {
        name: "Concours de programmation pour développeurs",
        start_at: FUTURE,
        url: "concours-dev-paris",
        description:
          "Une compétition de développement logiciel à Paris, ouverte à tous les développeurs.",
        geo_address_info: { city: "Paris", country_code: "fr" },
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].name).toBe("Concours de programmation pour développeurs");
  });

  // Case 3: Luma returns at most 50 matches and never says it left any out,
  // so a full page of hackathons has to be split into smaller areas.
  describe("area splitting", () => {
    // 80 hackathons spread west to east, served 50 at a time.
    const crowd: MockLumaEvent[] = Array.from({ length: 80 }, (_, i) => ({
      name: `Hackathon ${"abcdefghij"[i % 10].repeat(12)} ${i}`,
      start_at: new Date(Date.parse(FUTURE) + i * 86_400_000).toISOString(),
      url: `crowd-${i}`,
      coordinate: { latitude: 50, longitude: -10 + i * 0.5 },
    }));

    function mockMap(events: MockLumaEvent[]) {
      const fetchMock = vi.fn(async (input: string | URL | Request) => {
        const params = new URL(input.toString()).searchParams;
        const west = Number(params.get("west"));
        const east = Number(params.get("east"));
        const inside = events.filter(
          ({ coordinate }) =>
            coordinate!.longitude >= west && coordinate!.longitude <= east,
        );

        return {
          ok: true,
          status: 200,
          json: async () => buildLumaResponse(inside.slice(0, 50)),
          text: async () => "",
        } as Response;
      });

      vi.stubGlobal("fetch", fetchMock);
      return fetchMock;
    }

    async function run() {
      const pending = new LumaParser().parse();
      await vi.runAllTimersAsync();
      return pending;
    }

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("finds every hackathon beyond the first full page", async () => {
      const fetchMock = mockMap(crowd);
      const result = await run();

      expect(result.hackathons).toHaveLength(80);
      expect(result.status).toBe("ok");
      expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    });

    it("does not split a full page that is mostly unrelated events", async () => {
      const fetchMock = mockMap(
        crowd.map((event, i) =>
          i < 5 ? event : { ...event, name: `Networking dinner ${i}` },
        ),
      );
      const result = await run();

      expect(result.hackathons).toHaveLength(5);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("stops at the request limit and reports the run as partial", async () => {
      vi.stubEnv("LUMA_MAX_REQUESTS", "1");
      const fetchMock = mockMap(crowd);
      const result = await run();

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(result.hackathons).toHaveLength(50);
      expect(result.status).toBe("partial");
      expect(result.success).toBe(true);
      expect(result.errors[0]).toContain("1-request limit");
    });
  });

  it("uses Luma's coordinates only when the address is public", async () => {
    const coordinate = { latitude: 47.37, longitude: 8.54 };
    mockSearch([
      {
        name: "Open Address Hackathon",
        start_at: FUTURE,
        url: "open-address",
        coordinate,
        geo_address_visibility: "public",
      },
      {
        name: "Guests Only Buildathon",
        start_at: FUTURE,
        url: "hidden-address",
        coordinate,
        geo_address_visibility: "guests-only",
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results[0]).toMatchObject(coordinate);
    expect(results[1].latitude).toBeUndefined();
  });

  // Case 4: date + timezone handling.
  it("parses a Z-suffixed UTC start/end timestamp into equivalent Date objects", async () => {
    mockSearch([
      {
        name: "Timezone Aware Hackathon",
        start_at: FUTURE,
        end_at: "2025-07-02T18:00:00.000Z",
        url: "timezone-aware-hackathon",
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].date_start.toISOString()).toBe(FUTURE);
    expect(results[0].date_end?.toISOString()).toBe("2025-07-02T18:00:00.000Z");
  });

  // Case 5: known city, no country in the payload.
  //
  // Updated after issue #5's fix landed: mapEventToHackathon() now falls
  // back to `europeanCountries.inferCountryFromCity` (the same known-city
  // map lablab-parser.ts already used) before leaving country_code
  // undetermined, so a known city with no explicit country/region resolves
  // correctly with `location_confidence: "low"`.
  it("resolves a known city with no country data via the known-city fallback", async () => {
    mockSearch([
      {
        name: "Berlin Builders Hackathon",
        start_at: FUTURE,
        url: "berlin-builders-hackathon",
        geo_address_info: { city: "Berlin" },
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].city).toBe("Berlin");
    expect(results[0].country_code).toBe("DE");
    expect(results[0].location_confidence).toBe("low");
  });

  // Case 7 (Luma-level half): duplicate events collapse to one.
  it("deduplicates an identical event returned twice", async () => {
    const event: MockLumaEvent = {
      name: "Cross-Slug Hackathon",
      start_at: FUTURE,
      url: "cross-slug-hackathon",
    };

    mockSearch([event, event]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
  });

  // Case 8: past events are filtered out.
  it("filters out an event whose start date is already in the past", async () => {
    mockSearch([
      {
        name: "Already Started Hackathon",
        start_at: PAST,
        url: "already-started",
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(0);
  });

  // Case 9: unreachable page / network errors must not crash the parser.
  //
  // Updated after issue #6's fix landed: a total failure across every slug
  // is no longer indistinguishable from "zero real results" - it's now
  // reported as an empty hackathon list PLUS an explicit `status: "failed"`
  // and per-slug error messages, instead of silently resolving to `[]`.
  // Every fetch call now goes through fetchWithRetry (issue #30), which
  // retries a failing attempt with real setTimeout-based backoff before
  // giving up. Under the fake clock these tests use, that backoff never
  // elapses on its own, so we start the parse, advance the fake clock past
  // every retry/backoff window, then await the result -
  // same pattern as the pagination test above.
  it("reports status 'failed' (not a thrown error, not a silent empty success) when every request rejects", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network unreachable");
      }),
    );

    const pendingParse = new LumaParser().parse();
    await vi.advanceTimersByTimeAsync(30_000);
    const result = await pendingParse;

    expect(result.hackathons).toEqual([]);
    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("reports status 'failed' when Luma responds with a non-OK HTTP status ", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          ({
            ok: false,
            status: 503,
            text: async () => "Service Unavailable",
            json: async () => ({}),
          }) as Response,
      ),
    );

    const pendingParse = new LumaParser().parse();
    await vi.advanceTimersByTimeAsync(30_000);
    const result = await pendingParse;

    expect(result.hackathons).toEqual([]);
    expect(result.success).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  // Case 10: false positives (post-event announcements) are rejected.
  it("rejects an award-ceremony announcement even though its title contains 'hackathon'", async () => {
    mockSearch([
      {
        name: "AI Hackathon Winners Celebration",
        start_at: FUTURE,
        url: "winners-celebration",
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(0);
  });

  // Regression test for a real bug found in code review: normalizeCountry()
  // only ever returns a European code or undefined, so an explicit,
  // well-formed non-European country code (e.g. "US") from the source's
  // own structured data was being treated as "country undetermined"
  // instead of being recognized and dropped. See
  // europeanCountries.classifyCountryCode().
  it("drops an event whose source geography is an explicit non-European country", async () => {
    mockSearch([
      {
        name: "San Francisco AI Hackathon",
        start_at: FUTURE,
        url: "sf-hackathon",
        geo_address_info: { city: "San Francisco", country_code: "US" },
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(0);
  });

  // Issue #31: structured per-stage drop counts, wired into the existing
  // reject points (classifier, date window, country) rather than only
  // console.log/warn.
  it("reports structured dropped counts for classifier, date-window, and country rejections", async () => {
    mockSearch([
      // Rejected by the classifier (no hackathon-y keywords at all).
      {
        name: "Just A Regular Meetup",
        start_at: FUTURE,
        url: "regular-meetup",
      },
      // Rejected for being outside the configured future-date window.
      {
        name: "Far Future Hackathon",
        start_at: "2030-01-01T00:00:00.000Z",
        url: "far-future-hackathon",
      },
      // Rejected as an explicit non-European country.
      {
        name: "San Francisco AI Hackathon",
        start_at: FUTURE,
        url: "sf-hackathon-2",
        geo_address_info: { city: "San Francisco", country_code: "US" },
      },
      // Accepted, so the counts above aren't just "everything dropped".
      {
        name: "Zurich Builders Hackathon",
        start_at: FUTURE,
        url: "zurich-builders-hackathon-2",
        geo_address_info: { city: "Zurich", country_code: "ch" },
      },
    ]);

    const result = await new LumaParser().parse();

    expect(result.hackathons).toHaveLength(1);
    expect(result.dropped?.byClassifier).toBe(1);
    expect(result.dropped?.byDateWindow).toBe(1);
    expect(result.dropped?.byCountry).toBe(1);
  });

  // Regression test for a real bug found in a second round of code review:
  // the non-European check only ran `if (!country_code)`, AFTER the
  // region/city_state fallbacks - so an explicit non-European
  // geo.country_code ("US") could be silently overwritten by an unrelated
  // European-sounding `region` string before the check ever saw it.
  it("drops an event with explicit country_code US even when region says a European country", async () => {
    mockSearch([
      {
        name: "US Hackathon With Confusing Region",
        start_at: FUTURE,
        url: "us-confusing-region",
        geo_address_info: {
          city: "Paris",
          country_code: "US",
          region: "France",
        },
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(0);
  });

  // Regression test for a second bug found in the same review round:
  // classifyCountryCode() was applied to `region`/city_state free text too,
  // not just the explicit geo.country_code field - so a 2-letter
  // administrative abbreviation coincidentally shaped like a country code
  // (e.g. "NY") could cause a false "non-European" drop of a genuinely
  // European event.
  it("does not drop a European event just because `region` looks like a 2-letter code", async () => {
    mockSearch([
      {
        name: "Zurich Builders Hackathon",
        start_at: FUTURE,
        url: "zurich-ny-region-text",
        geo_address_info: { city: "Zurich", region: "NY" },
      },
    ]);

    const results = (await new LumaParser().parse()).hackathons;

    expect(results).toHaveLength(1);
    expect(results[0].country_code).toBe("CH");
  });
});
