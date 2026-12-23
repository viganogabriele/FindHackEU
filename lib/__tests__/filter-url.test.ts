import { describe, expect, it } from "vitest";
import { initialFilters, type FilterState } from "@/contexts/filter-context";
import { readFiltersFromSearch, writeFiltersToSearch } from "@/lib/filter-url";

const filters: FilterState = {
  search: "robot & ai",
  locations: ["country:IT", "Milan, Italy"],
  radius: {
    query: "Porta Venezia, Milano",
    latitude: 45.47,
    longitude: 9.2,
    radiusKm: 50,
  },
  topics: ["AI"],
  eventTypes: ["hackathon", "other"],
  dateRange: { from: new Date(2027, 0, 1), to: new Date(2027, 0, 31) },
  status: "past",
  sort: "desc",
  format: "in-person",
  includeNonEnglish: false,
  showBookmarked: true,
};

describe("filter URL", () => {
  it("survives a round trip", () => {
    const search = writeFiltersToSearch("", filters, "map");
    expect(readFiltersFromSearch(search)).toEqual({ filters, view: "map" });
  });

  it("adds nothing for the defaults and keeps foreign parameters", () => {
    expect(writeFiltersToSearch("", initialFilters, "list")).toBe("");
    expect(
      writeFiltersToSearch("?utm_source=x&q=old", initialFilters, "list"),
    ).toBe("?utm_source=x");
  });

  it("never writes the visitor's own position", () => {
    const radius = { ...filters.radius!, fromDevice: true };
    expect(
      writeFiltersToSearch("", { ...initialFilters, radius }, "list"),
    ).toBe("");
  });

  it("ignores malformed values", () => {
    expect(
      readFiltersFromSearch(
        "?from=2027-02-31&topic=Nope&type=x&format=y&near=abc&view=z",
      ),
    ).toEqual({ filters: initialFilters, view: "list" });
  });
});
