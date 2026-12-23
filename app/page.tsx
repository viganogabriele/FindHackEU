"use client";

import dynamic from "next/dynamic";
import HackathonList from "@/components/hackathon-list";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { useEffect, useState, useMemo, useCallback } from "react";
import type { DateRange } from "react-day-picker";
import { Hackathon } from "@/types/hackathon";
import { FilterProvider } from "@/contexts/filter-context";
import { buildLocationOptions } from "@/lib/location-filter";
import { dedupeByNormalizedUrl } from "@/lib/dedup/url-normalizer";
import { useTranslation } from "@/contexts/translation-context";
import { AlertCircle } from "lucide-react";
import { FiltersPanel } from "@/components/filters-panel";
import { PublicSubmitForm } from "@/components/public-submit-form";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { useFilters } from "@/contexts/filter-context";
import { filterAndSortHackathons } from "@/lib/filter-hackathons";
import {
  readFiltersFromSearch,
  writeFiltersToSearch,
  type HomeView,
} from "@/lib/filter-url";
import { hasEnded } from "@/lib/hackathon-sections";
import {
  useBookmarksHydration,
  useBookmarksStore,
} from "@/lib/bookmarks-store";
import {
  List,
  Map as MapIcon,
  CalendarDays,
  Heart,
  ArrowLeft,
} from "lucide-react";
import type { HackathonTopic } from "@/lib/constants/topics";

const HackathonMap = dynamic(() => import("@/components/hackathon-map"), {
  ssr: false,
});
const HackathonCalendar = dynamic(
  () => import("@/components/hackathon-calendar"),
  { ssr: false },
);

const NO_BOOKMARKS: readonly string[] = [];

async function fetchByStatus(
  status: "upcoming" | "estimated" | "past",
): Promise<Hackathon[]> {
  const response = await fetch(`/api/hackathons?status=${status}`);
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      typeof body?.error === "string"
        ? body.error
        : `Request failed with status ${response.status}`,
    );
  }

  return body?.data ?? [];
}

export default function Home() {
  const [upcoming, setUpcoming] = useState<Hackathon[] | null>(null);
  const [past, setPast] = useState<Hackathon[] | null>(null);
  // Per list: a failed download of past events must not hide the upcoming ones.
  const [errors, setErrors] = useState<
    Partial<Record<"upcoming" | "past", string>>
  >({});

  const load = useCallback(async (status: "upcoming" | "past") => {
    setErrors((previous) => ({ ...previous, [status]: undefined }));
    try {
      if (status === "past") {
        setPast(await fetchByStatus("past"));
        return;
      }

      // "estimated" events were approved without an exact date (see
      // lib/services/promote-candidate.ts). To a visitor that is still an
      // upcoming event, so they share its list.
      const [dated, estimated] = await Promise.all([
        fetchByStatus("upcoming"),
        fetchByStatus("estimated"),
      ]);
      const now = new Date();
      setUpcoming(
        dedupeByNormalizedUrl([
          ...dated.filter((hackathon) => !hasEnded(hackathon, now)),
          ...estimated,
        ]),
      );
    } catch (err) {
      console.error("Error fetching hackathons:", err);
      const message = err instanceof Error ? err.message : "Unknown error";
      setErrors((previous) => ({ ...previous, [status]: message }));
    }
  }, []);

  const { uniqueUpcomingLocations, uniquePastLocations, uniqueTopics } =
    useMemo(() => {
      // Location options for each status, one country-wide entry per
      // distinct country plus every distinct "City, Country" combination
      // (issue #73 - lets a visitor filter by "all of Italy" instead of
      // picking every city one at a time).
      const upcomingLocations = buildLocationOptions(upcoming ?? []);
      const pastLocations = buildLocationOptions(past ?? []);

      const allHackathons = [...(upcoming ?? []), ...(past ?? [])];
      const topics = Array.from(
        new Set(allHackathons.flatMap((h) => h.topics || [])),
      );

      return {
        uniqueUpcomingLocations: upcomingLocations,
        uniquePastLocations: pastLocations,
        uniqueTopics: topics.sort(),
      };
    }, [upcoming, past]);

  return (
    <FilterProvider
      locationOptionsByStatus={{
        upcoming: uniqueUpcomingLocations,
        past: uniquePastLocations,
      }}
    >
      <HomeContent
        upcoming={upcoming}
        past={past}
        errors={errors}
        load={load}
        uniqueUpcomingLocations={uniqueUpcomingLocations}
        uniquePastLocations={uniquePastLocations}
        uniqueTopics={uniqueTopics}
      />
    </FilterProvider>
  );
}

function HomeContent({
  upcoming,
  past,
  errors,
  load,
  uniqueUpcomingLocations,
  uniquePastLocations,
  uniqueTopics,
}: {
  /** `null` until downloaded. */
  upcoming: Hackathon[] | null;
  past: Hackathon[] | null;
  errors: Partial<Record<"upcoming" | "past", string>>;
  load: (status: "upcoming" | "past") => void;
  uniqueUpcomingLocations: string[];
  uniquePastLocations: string[];
  uniqueTopics: HackathonTopic[];
}) {
  const { filters, setFilters, updateFilter } = useFilters();
  const { locale, t } = useTranslation();
  useBookmarksHydration();
  const bookmarkedIds = useBookmarksStore((state) => state.bookmarkedIds);
  // Bookmark changes cannot affect the list while this filter is disabled.
  const effectiveBookmarkedIds = filters.showBookmarked
    ? bookmarkedIds
    : NO_BOOKMARKS;
  const [view, setView] = useState<HomeView>("list");
  // The address is only readable in the browser, so the first render uses the
  // defaults (matching the server's HTML) and the link's filters follow.
  const [urlRead, setUrlRead] = useState(false);

  useEffect(() => {
    if (urlRead) {
      const search = writeFiltersToSearch(
        window.location.search,
        filters,
        view,
      );
      if (search !== window.location.search) {
        window.history.replaceState(
          window.history.state,
          "",
          `${window.location.pathname}${search}${window.location.hash}`,
        );
      }
      return;
    }

    const fromUrl = readFiltersFromSearch(window.location.search);
    setFilters(fromUrl.filters);
    // One extra render, once, right after hydration: the address bar is an
    // external source the server render cannot see.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setView(fromUrl.view);
    setUrlRead(true);
  }, [urlRead, filters, view, setFilters]);

  // Past events are ten times the size of the upcoming list and most visitors
  // never open them, so they are downloaded on demand.
  const current = filters.status === "upcoming" ? upcoming : past;
  const loading = current === null;
  const error = errors[filters.status];

  useEffect(() => {
    if (urlRead && current === null) load(filters.status);
  }, [urlRead, current, filters.status, load]);

  // Set when a calendar day cell is clicked, so the resulting single-day
  // filter can be undone by "back to calendar" without losing whatever
  // filters (topics, location, ...) were already active before that click -
  // only the day filter and the view itself get restored, nothing else.
  const [calendarDayOrigin, setCalendarDayOrigin] = useState<{
    view: HomeView;
    dateRange: DateRange | undefined;
    day: Date;
  } | null>(null);

  const handleSelectCalendarDay = useCallback(
    (day: Date) => {
      setCalendarDayOrigin({ view, dateRange: filters.dateRange, day });
      updateFilter("dateRange", { from: day, to: day });
      setView("list");
      // Switching view re-renders in place rather than navigating, so the
      // page keeps whatever scroll position the calendar was at - on the
      // mobile agenda that's often far down the page (each day with events
      // is its own row), landing the resulting list mid-page instead of at
      // its top. Found live, 2026-09-06: tapping a day well into the month
      // on mobile opened the list scrolled to roughly where that day's row
      // had been, not to the top.
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [view, filters.dateRange, updateFilter],
  );

  const handleBackToCalendar = useCallback(() => {
    if (!calendarDayOrigin) return;
    updateFilter("dateRange", calendarDayOrigin.dateRange);
    setView(calendarDayOrigin.view);
    setCalendarDayOrigin(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [calendarDayOrigin, updateFilter]);

  // Only offer "back to calendar" while the filter it would undo is still
  // exactly the one that click applied - if the visitor has since changed
  // the date filter (or anything else that resets it) by hand, there is
  // nothing day-specific left to undo.
  const showBackToCalendar =
    calendarDayOrigin !== null &&
    view === "list" &&
    filters.dateRange?.from?.getTime() === calendarDayOrigin.day.getTime() &&
    filters.dateRange?.to?.getTime() === calendarDayOrigin.day.getTime();

  const filteredHackathons = useMemo(
    () =>
      filterAndSortHackathons(
        current ?? [],
        filters,
        locale,
        effectiveBookmarkedIds,
      ),
    [filters, locale, current, effectiveBookmarkedIds],
  );

  return (
    <div className="flex min-h-screen flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-screen-2xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <TranslatedHeader upcoming={upcoming} />
        <Separator className="my-8 [mask-image:linear-gradient(to_right,transparent,black_15%,black_85%,transparent)]" />
        <FiltersPanel
          uniqueUpcomingLocations={uniqueUpcomingLocations}
          uniquePastLocations={uniquePastLocations}
          uniqueTopics={uniqueTopics}
          viewToggle={
            !loading ? (
              <div
                className="inline-flex items-center rounded-md border bg-muted/30 p-1"
                role="group"
                aria-label={t("view.label")}
              >
                <Button
                  variant={view === "list" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-10 sm:h-8"
                  aria-pressed={view === "list"}
                  aria-label={t("view.list")}
                  title={t("view.list")}
                  onClick={() => setView("list")}
                >
                  <List />
                  <span className="hidden sm:inline">{t("view.list")}</span>
                </Button>
                <Button
                  variant={view === "map" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-10 sm:h-8"
                  aria-pressed={view === "map"}
                  aria-label={t("view.map")}
                  title={t("view.map")}
                  onClick={() => setView("map")}
                >
                  <MapIcon />
                  <span className="hidden sm:inline">{t("view.map")}</span>
                </Button>
                <Button
                  variant={view === "calendar" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-10 sm:h-8"
                  aria-pressed={view === "calendar"}
                  aria-label={t("view.calendar")}
                  title={t("view.calendar")}
                  onClick={() => setView("calendar")}
                >
                  <CalendarDays />
                  <span className="hidden sm:inline">{t("view.calendar")}</span>
                </Button>
              </div>
            ) : null
          }
          bookmarkToggle={
            !loading ? (
              <div className="inline-flex items-center rounded-md border bg-muted/30 p-1">
                <Button
                  variant={filters.showBookmarked ? "secondary" : "ghost"}
                  size="icon"
                  className="h-10 w-10 sm:h-8 sm:w-8"
                  aria-label={t("bookmark.button")}
                  title={t("bookmark.button")}
                  aria-pressed={filters.showBookmarked}
                  onClick={() =>
                    updateFilter("showBookmarked", !filters.showBookmarked)
                  }
                >
                  <Heart className="size-4" aria-hidden="true" />
                </Button>
              </div>
            ) : null
          }
        />
        {error ? (
          <ErrorState message={error} onRetry={() => load(filters.status)} />
        ) : (
          <>
            {!loading && <PublicSubmitForm className="mb-6 w-full sm:hidden" />}

            {view === "map" && !loading ? (
              <HackathonMap hackathons={filteredHackathons} />
            ) : view === "calendar" && !loading ? (
              <HackathonCalendar
                hackathons={filteredHackathons}
                onSelectDay={handleSelectCalendarDay}
              />
            ) : (
              <>
                {showBackToCalendar && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mb-4"
                    onClick={handleBackToCalendar}
                  >
                    <ArrowLeft />
                    {t("calendarView.backToCalendar")}
                  </Button>
                )}
                <HackathonList
                  upcoming={upcoming ?? []}
                  past={past ?? []}
                  loading={loading}
                  filteredHackathons={filteredHackathons}
                />
              </>
            )}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-lg border border-destructive/30 bg-destructive/5 py-16 text-center">
      <AlertCircle className="h-10 w-10 text-destructive" />
      <div>
        <p className="font-medium text-destructive">{t("error.loadFailed")}</p>
        <p className="mt-1 text-sm text-muted-foreground">{message}</p>
      </div>
      <Button variant="outline" onClick={onRetry}>
        {t("error.retry")}
      </Button>
    </div>
  );
}

function TranslatedHeader({ upcoming }: { upcoming: Hackathon[] | null }) {
  const { t } = useTranslation();
  const online = upcoming?.filter((h) => h.location_type === "online") ?? [];
  const physical = upcoming?.filter((h) => h.location_type !== "online") ?? [];
  const countries = new Set(
    physical.map((h) => h.country_code).filter(Boolean),
  );

  return (
    <div>
      <h1 className="mb-3 text-3xl font-bold text-balance">
        {t("hero.title")}
      </h1>
      {/* The subtitle holds the line until the numbers are in. */}
      <p className="text-muted-foreground">
        {upcoming?.length
          ? t("hero.stats", {
              physical: physical.length,
              countries: countries.size,
              online: online.length,
            })
          : t("subtitle")}
      </p>
    </div>
  );
}
