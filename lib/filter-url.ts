import {
  initialFilters,
  type EventFormat,
  type FilterState,
} from "@/contexts/filter-context";
import { EVENT_TYPES } from "@/lib/event-type";
import { isValidTopic } from "@/lib/constants/topics";

export type HomeView = "list" | "map" | "calendar";

/** Every query parameter this module owns; others are left untouched. */
const KEYS = [
  "q",
  "loc",
  "near",
  "topic",
  "type",
  "from",
  "to",
  "status",
  "sort",
  "format",
  "lang",
  "saved",
  "view",
] as const;

function formatDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseDay(value: string | null): Date | undefined {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  const date = new Date(+match[1], +match[2] - 1, +match[3]);
  // Rejects overflow such as 2026-02-31.
  return formatDay(date) === value ? date : undefined;
}

/**
 * Writes the filters into `search`, so a filtered view can be bookmarked and
 * shared. Defaults are left out to keep the plain address clean.
 */
export function writeFiltersToSearch(
  search: string,
  filters: FilterState,
  view: HomeView,
): string {
  const params = new URLSearchParams(search);
  KEYS.forEach((key) => params.delete(key));

  if (filters.search) params.set("q", filters.search);
  filters.locations.forEach((location) => params.append("loc", location));
  // The visitor's own position stays out of a link they may share.
  if (filters.radius && !filters.radius.fromDevice) {
    const { latitude, longitude, radiusKm, query } = filters.radius;
    params.set("near", [latitude, longitude, radiusKm, query].join(","));
  }
  filters.topics.forEach((topic) => params.append("topic", topic));
  if (filters.eventTypes.length < EVENT_TYPES.length) {
    filters.eventTypes.forEach((type) => params.append("type", type));
  }
  if (filters.dateRange?.from) {
    params.set("from", formatDay(filters.dateRange.from));
  }
  if (filters.dateRange?.to) params.set("to", formatDay(filters.dateRange.to));
  if (filters.status === "past") params.set("status", "past");
  if (filters.sort === "desc") params.set("sort", "desc");
  if (filters.format !== "all") params.set("format", filters.format);
  if (!filters.includeNonEnglish) params.set("lang", "mine");
  if (filters.showBookmarked) params.set("saved", "1");
  if (view !== "list") params.set("view", view);

  const result = params.toString();
  return result ? `?${result}` : "";
}

/** Reads filters back. Anything unknown or malformed falls back to default. */
export function readFiltersFromSearch(search: string): {
  filters: FilterState;
  view: HomeView;
} {
  const params = new URLSearchParams(search);
  const from = parseDay(params.get("from"));
  const to = parseDay(params.get("to"));
  const eventTypes = EVENT_TYPES.filter((type) =>
    params.getAll("type").includes(type),
  );
  const format = params.get("format");
  const view = params.get("view");

  return {
    filters: {
      ...initialFilters,
      search: params.get("q") ?? "",
      locations: params.getAll("loc"),
      radius: parseRadius(params.get("near")),
      topics: params.getAll("topic").filter(isValidTopic),
      eventTypes:
        eventTypes.length > 0 ? eventTypes : initialFilters.eventTypes,
      dateRange: from ? { from, to } : undefined,
      status: params.get("status") === "past" ? "past" : "upcoming",
      sort: params.get("sort") === "desc" ? "desc" : "asc",
      format:
        format === "in-person" || format === "online"
          ? (format satisfies EventFormat)
          : "all",
      includeNonEnglish: params.get("lang") !== "mine",
      showBookmarked: params.get("saved") === "1",
    },
    view: view === "map" || view === "calendar" ? view : "list",
  };
}

function parseRadius(value: string | null): FilterState["radius"] {
  if (!value) return null;
  const [latitude, longitude, radiusKm] = value.split(",", 3).map(Number);
  const query = value.split(",").slice(3).join(",");
  const valid =
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    radiusKm > 0 &&
    radiusKm <= 500 &&
    query !== "";
  return valid ? { latitude, longitude, radiusKm, query } : null;
}
