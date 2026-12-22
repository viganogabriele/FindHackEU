"use client";

import { createContext, useContext, useState, ReactNode } from "react";
import { DateRange } from "react-day-picker";
import type { HackathonTopic } from "@/lib/constants/topics";
import type { RadiusFilter } from "@/lib/location-filter";
import { EVENT_TYPES, type EventType } from "@/lib/event-type";

/** Hybrid events belong to both sides, unannounced ones to "in-person". */
export type EventFormat = "all" | "in-person" | "online";

export interface FilterState {
  search: string;
  locations: string[];
  radius: RadiusFilter | null;
  topics: HackathonTopic[];
  eventTypes: EventType[];
  dateRange: DateRange | undefined;
  status: "upcoming" | "past";
  sort: "asc" | "desc";
  // Whether to include hackathons whose title looks like a language other
  // than English or the active site locale (see lib/detect-non-english.ts).
  // Defaults to true: the underlying heuristic is a best-effort guess (found
  // live to have false negatives - a German title slipping through while the
  // toggle was off), so hiding results by default on an unreliable signal
  // was more confusing than helpful. It's an opt-out filter now, not opt-in.
  includeNonEnglish: boolean;
  format: EventFormat;
  showBookmarked: boolean;
}

export interface FilterContextType {
  filters: FilterState;
  setFilters: (filters: FilterState) => void;
  updateFilter: <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => void;
  clearFilters: () => void;
}

const FilterContext = createContext<FilterContextType | undefined>(undefined);

export const initialFilters: FilterState = {
  search: "",
  locations: [],
  radius: null,
  topics: [],
  // All 4 checked by default rather than none - an empty array and "every
  // type selected" both show every hackathon (lib/filter-hackathons.ts's
  // eventTypes check short-circuits on length === 0), but unchecked
  // checkboxes read as "nothing selected" to a visitor even though nothing
  // is actually being filtered out.
  eventTypes: [...EVENT_TYPES],
  dateRange: undefined,
  status: "upcoming",
  sort: "asc",
  includeNonEnglish: true,
  format: "all",
  showBookmarked: false,
};

export function retainAvailableLocations(
  selectedLocations: string[],
  availableLocations: string[],
) {
  // Past events are only downloaded when asked for, so "no options" means
  // "not known yet" and must not throw the visitor's selection away.
  if (availableLocations.length === 0) return selectedLocations;

  const available = new Set(availableLocations);
  return selectedLocations.filter((location) => available.has(location));
}

export function FilterProvider({
  children,
  locationOptionsByStatus = { upcoming: [], past: [] },
}: {
  children: ReactNode;
  locationOptionsByStatus?: Record<FilterState["status"], string[]>;
}) {
  const [filters, setFilters] = useState<FilterState>(initialFilters);

  const updateFilter = <K extends keyof FilterState>(
    key: K,
    value: FilterState[K],
  ) => {
    setFilters((prev) => {
      if (key === "status") {
        const status = value as FilterState["status"];
        return {
          ...prev,
          status,
          locations: retainAvailableLocations(
            prev.locations,
            locationOptionsByStatus[status],
          ),
        };
      }
      return { ...prev, [key]: value };
    });
  };

  const clearFilters = () => {
    setFilters({
      ...initialFilters,
      status: filters.status,
      sort: filters.sort,
    });
  };

  return (
    <FilterContext.Provider
      value={{
        filters,
        setFilters,
        updateFilter,
        clearFilters,
      }}
    >
      {children}
    </FilterContext.Provider>
  );
}

export function useFilters() {
  const context = useContext(FilterContext);
  if (context === undefined) {
    throw new Error("useFilters must be used within a FilterProvider");
  }
  return context;
}
