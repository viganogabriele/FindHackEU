import type { EventFormat, FilterState } from "@/contexts/filter-context";
import { europeanCountries } from "@/lib/european-countries";
import { looksLikeForeignLanguage } from "@/lib/detect-non-english";
import {
  hackathonMatchesLocationFilter,
  hackathonMatchesRadiusFilter,
} from "@/lib/location-filter";
import { filterBookmarkedHackathons } from "@/lib/bookmarks-store";
import { getEventType } from "@/lib/event-type";
import type { Hackathon } from "@/types/hackathon";

/** Last instant of `date`'s local calendar day. */
function endOfDay(date: Date): Date {
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return end;
}

function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/**
 * Every typed word must match. In the name it may match anywhere ("hack" finds
 * "ExeHacks"); in city, country and topics only at the start of a word, so
 * "ai" doesn't return everything in Spain.
 */
function matchesSearch(
  hackathon: Hackathon,
  terms: string[],
  countryNames: Intl.DisplayNames,
): boolean {
  if (terms.length === 0) return true;

  const name = normalize(hackathon.name);
  const code = hackathon.country_code;
  const words = normalize(
    [
      hackathon.city,
      hackathon.venue,
      // `of` throws on anything that is not shaped like a region code.
      code && /^[a-z]{2}$/i.test(code) && countryNames.of(code),
      code && europeanCountries.getCountryName(code),
      ...(hackathon.topics ?? []),
    ]
      .filter(Boolean)
      .join(" "),
  ).split(/[^\p{L}\p{N}]+/u);

  return terms.every(
    (term) =>
      name.includes(term) || words.some((word) => word.startsWith(term)),
  );
}

function matchesFormat(
  locationType: Hackathon["location_type"],
  format: EventFormat,
): boolean {
  if (format === "all" || locationType === "hybrid") return true;
  return (locationType === "online") === (format === "online");
}

export function filterAndSortHackathons(
  hackathons: Hackathon[],
  filters: FilterState,
  locale: string,
  bookmarkedIds: readonly string[] = [],
) {
  const searchTerms = normalize(filters.search).split(/\s+/).filter(Boolean);
  const countryNames = new Intl.DisplayNames([locale, "en"], {
    type: "region",
  });

  const filtered = hackathons.filter((hackathon) => {
    if (!matchesSearch(hackathon, searchTerms, countryNames)) {
      return false;
    }

    if (
      !hackathonMatchesLocationFilter(
        hackathon.city,
        hackathon.country_code,
        filters.locations,
      ) ||
      !hackathonMatchesRadiusFilter(
        hackathon.latitude,
        hackathon.longitude,
        filters.radius,
      )
    ) {
      return false;
    }

    if (filters.topics.length > 0) {
      const hackathonTopics = hackathon.topics || [];
      if (!filters.topics.some((topic) => hackathonTopics.includes(topic))) {
        return false;
      }
    }

    if (
      filters.eventTypes.length > 0 &&
      !filters.eventTypes.includes(getEventType(hackathon.name))
    ) {
      return false;
    }

    if (
      !filters.includeNonEnglish &&
      looksLikeForeignLanguage(hackathon.name, locale)
    ) {
      return false;
    }

    if (!matchesFormat(hackathon.location_type, filters.format)) {
      return false;
    }

    if (filters.dateRange?.from || filters.dateRange?.to) {
      const { from, to } = filters.dateRange;
      // A single exact day (from === to, as the calendar view's day click
      // sets) needs true start..end overlap, not just a date_start check -
      // lib/calendar-hackathons.ts's hackathonDayKeys buckets a multi-day
      // hackathon onto every day it spans, so clicking a calendar day that
      // shows a hackathon (because it's still running that day) must find
      // that same hackathon here even though it started on an earlier day.
      // A genuine multi-day range picked in the filters panel keeps the
      // simpler date_start-only semantics below - "starting after the
      // range ends" is intentionally about date_start there (see the
      // "still excludes" tests in filter-hackathons.test.ts), not overlap.
      if (from && to && from.getTime() === to.getTime()) {
        const start = new Date(hackathon.date_start);
        const endRaw = hackathon.date_end
          ? new Date(hackathon.date_end)
          : start;
        const end =
          Number.isNaN(endRaw.getTime()) || endRaw < start ? start : endRaw;
        if (start > endOfDay(to) || end < from) {
          return false;
        }
      } else {
        const hackathonDate = new Date(hackathon.date_start);
        if (from && hackathonDate < from) {
          return false;
        }
        // `to` comes from react-day-picker as that day at local midnight, so
        // comparing against it directly excluded every event on the last day
        // the visitor picked - a range ending "10 Oct" dropped a hackathon
        // starting 10 Oct at 09:00. Both ends of a picked range are
        // inclusive in the UI, so the upper bound is the end of that day.
        if (to && hackathonDate > endOfDay(to)) {
          return false;
        }
      }
    }

    return true;
  });

  const bookmarked = filters.showBookmarked
    ? filterBookmarkedHackathons(filtered, bookmarkedIds)
    : filtered;

  return [...bookmarked].sort((a, b) => {
    const dateA = new Date(a.date_start).getTime();
    const dateB = new Date(b.date_start).getTime();
    return filters.sort === "asc" ? dateA - dateB : dateB - dateA;
  });
}
