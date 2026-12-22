import { describe, expect, it } from "vitest";
import type { Hackathon } from "@/types/hackathon";
import { initialFilters } from "@/contexts/filter-context";
import { filterAndSortHackathons } from "@/lib/filter-hackathons";

const baseHackathon = {
  id: "1",
  name: "Berlin AI Hackathon",
  city: "Berlin",
  country_code: "DE",
  latitude: 52.52,
  longitude: 13.405,
  date_start: "2026-10-10T09:00:00Z",
  date_end: "2026-10-11T17:00:00Z",
  topics: ["AI"],
} as Hackathon;

describe("filterAndSortHackathons", () => {
  it("returns the same filtered and sorted collection a map should render", () => {
    const filters = {
      search: "berlin",
      locations: [],
      radius: null,
      topics: [],
      eventTypes: [],
      dateRange: undefined,
      status: "upcoming" as const,
      sort: "asc" as const,
      includeNonEnglish: false,
      format: "all" as const,
      showBookmarked: false,
    };

    expect(filterAndSortHackathons([baseHackathon], filters, "en")).toEqual([
      baseHackathon,
    ]);
  });

  it("keeps events without coordinates in the filtered result for the list", () => {
    const withoutCoordinates = {
      ...baseHackathon,
      id: "2",
      name: "Online Hackathon",
      latitude: null,
      longitude: null,
    };

    const filters = {
      search: "",
      locations: [],
      radius: null,
      topics: [],
      eventTypes: [],
      dateRange: undefined,
      status: "upcoming" as const,
      sort: "asc" as const,
      includeNonEnglish: false,
      format: "all" as const,
      showBookmarked: false,
    };

    expect(
      filterAndSortHackathons([withoutCoordinates], filters, "en"),
    ).toEqual([withoutCoordinates]);
  });

  it("filters the shared result to bookmarked events when requested", () => {
    const otherHackathon = {
      ...baseHackathon,
      id: "2",
      name: "Paris Web Hackathon",
      city: "Paris",
      country_code: "FR",
      date_start: "2026-09-10T09:00:00Z",
    };
    const filters = {
      search: "",
      locations: [],
      radius: null,
      topics: [],
      eventTypes: [],
      dateRange: undefined,
      status: "upcoming" as const,
      sort: "asc" as const,
      includeNonEnglish: false,
      format: "all" as const,
      showBookmarked: true,
    };

    expect(
      filterAndSortHackathons([baseHackathon, otherHackathon], filters, "en", [
        baseHackathon.id,
      ]),
    ).toEqual([baseHackathon]);
  });

  it("includes online events by default", () => {
    const onlineHackathon = {
      ...baseHackathon,
      id: "2",
      name: "Remote Web Hackathon",
      location_type: "online" as const,
    };
    const filters = {
      search: "",
      locations: [],
      radius: null,
      topics: [],
      eventTypes: [],
      dateRange: undefined,
      status: "upcoming" as const,
      sort: "asc" as const,
      includeNonEnglish: false,
      format: "all" as const,
      showBookmarked: false,
    };

    expect(
      filterAndSortHackathons([baseHackathon, onlineHackathon], filters, "en"),
    ).toEqual([baseHackathon, onlineHackathon]);
  });

  it("hides online events when only in-person events are wanted", () => {
    const onlineHackathon = {
      ...baseHackathon,
      id: "2",
      name: "Remote Web Hackathon",
      location_type: "online" as const,
    };
    const filters = {
      search: "",
      locations: [],
      radius: null,
      topics: [],
      eventTypes: [],
      dateRange: undefined,
      status: "upcoming" as const,
      sort: "asc" as const,
      includeNonEnglish: false,
      format: "in-person" as const,
      showBookmarked: false,
    };

    expect(
      filterAndSortHackathons([baseHackathon, onlineHackathon], filters, "en"),
    ).toEqual([baseHackathon]);
  });

  it("filters challenge events independently from hackathons", () => {
    const challenge = {
      ...baseHackathon,
      id: "challenge",
      name: "Open Data Challenge",
    };
    const filters = {
      search: "",
      locations: [],
      radius: null,
      topics: [],
      eventTypes: ["challenge" as const],
      dateRange: undefined,
      status: "upcoming" as const,
      sort: "asc" as const,
      includeNonEnglish: true,
      format: "all" as const,
      showBookmarked: false,
    };

    expect(
      filterAndSortHackathons([baseHackathon, challenge], filters, "en"),
    ).toEqual([challenge]);
  });
  // react-day-picker hands back both ends of a picked range at local
  // midnight. Comparing `date_start` against `to` directly dropped every
  // event on the last day the visitor picked: "1 Oct - 10 Oct" excluded a
  // hackathon starting 10 Oct at 09:00, which reads as the filter simply
  // losing events.
  describe("date range", () => {
    const rangeFilters = (from: Date | undefined, to: Date | undefined) => ({
      search: "",
      locations: [],
      radius: null,
      topics: [],
      eventTypes: [],
      dateRange: { from, to },
      status: "upcoming" as const,
      sort: "asc" as const,
      includeNonEnglish: false,
      format: "all" as const,
      showBookmarked: false,
    });

    // baseHackathon starts 2026-10-10T09:00:00Z.
    const lastDay = new Date(2026, 9, 10);
    const firstDay = new Date(2026, 9, 1);

    it("includes an event starting on the last day of the range", () => {
      expect(
        filterAndSortHackathons(
          [baseHackathon],
          rangeFilters(firstDay, lastDay),
          "en",
        ),
      ).toEqual([baseHackathon]);
    });

    it("includes an event on a single-day range covering only that day", () => {
      expect(
        filterAndSortHackathons(
          [baseHackathon],
          rangeFilters(lastDay, lastDay),
          "en",
        ),
      ).toEqual([baseHackathon]);
    });

    it("still excludes an event starting after the range ends", () => {
      expect(
        filterAndSortHackathons(
          [baseHackathon],
          rangeFilters(firstDay, new Date(2026, 9, 9)),
          "en",
        ),
      ).toEqual([]);
    });

    it("still excludes an event starting before the range begins", () => {
      expect(
        filterAndSortHackathons(
          [baseHackathon],
          rangeFilters(new Date(2026, 9, 11), undefined),
          "en",
        ),
      ).toEqual([]);
    });

    // baseHackathon runs 2026-10-10T09:00Z .. 2026-10-11T17:00Z.
    // lib/calendar-hackathons.ts's hackathonDayKeys buckets it onto both
    // 10 and 11 Oct, and the calendar view's "click a day" filter sets an
    // exact from===to single-day range - this must match the same days
    // the calendar counted the event on, not just its date_start day.
    it("includes a multi-day event on a single-day range for a day it's still running on, not just its start day", () => {
      const secondDay = new Date(2026, 9, 11);
      expect(
        filterAndSortHackathons(
          [baseHackathon],
          rangeFilters(secondDay, secondDay),
          "en",
        ),
      ).toEqual([baseHackathon]);
    });

    it("excludes a multi-day event on a single-day range for a day outside its start..end span", () => {
      const dayAfter = new Date(2026, 9, 12);
      expect(
        filterAndSortHackathons(
          [baseHackathon],
          rangeFilters(dayAfter, dayAfter),
          "en",
        ),
      ).toEqual([]);
    });
  });

  describe("search", () => {
    const search = (text: string, hackathon = baseHackathon, locale = "en") =>
      filterAndSortHackathons(
        [hackathon],
        { ...initialFilters, search: text },
        locale,
      ).length === 1;

    it("matches city, country and topic, not only the name", () => {
      const hackathon = {
        ...baseHackathon,
        name: "Winter Sprint",
        city: "München",
      };
      expect(search("munchen", hackathon)).toBe(true);
      expect(search("germany", hackathon)).toBe(true);
      expect(search("Germania", hackathon, "it")).toBe(true);
      expect(search("ai germany", hackathon)).toBe(true);
      expect(search("ai france", hackathon)).toBe(false);
    });

    it("does not match the middle of a country name", () => {
      const spanish = {
        ...baseHackathon,
        name: "Hack the Gap",
        city: "Sevilla",
        country_code: "ES",
        topics: [],
      };
      expect(search("ai", spanish)).toBe(false);
      expect(search("spa", spanish)).toBe(true);
    });
  });

  it("counts a hybrid event as both in person and online", () => {
    const hybrid = {
      ...baseHackathon,
      location_type: "hybrid",
    } as Hackathon;
    for (const format of ["in-person", "online"] as const) {
      expect(
        filterAndSortHackathons([hybrid], { ...initialFilters, format }, "en"),
      ).toHaveLength(1);
    }
  });
});
