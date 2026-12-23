// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FiltersPanel } from "@/components/filters-panel";
import { weekendRange } from "@/components/quick-filters";
import { FilterProvider } from "@/contexts/filter-context";
import { TranslationProvider } from "@/contexts/translation-context";

afterEach(cleanup);

vi.stubGlobal(
  "ResizeObserver",
  class ResizeObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

describe("FiltersPanel", () => {
  it("offers independently selectable event-type filters, all checked by default", () => {
    render(
      <TranslationProvider>
        <FilterProvider>
          <FiltersPanel
            uniqueUpcomingLocations={[]}
            uniquePastLocations={[]}
            uniqueTopics={[]}
          />
        </FilterProvider>
      </TranslationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(screen.getByText("Event type")).toBeTruthy();
    const hackathon = screen.getByRole("checkbox", { name: "Hackathon" });
    const challenge = screen.getByRole("checkbox", { name: "Challenge" });
    // All 4 types start selected - unchecked-by-default read as "nothing
    // selected" to a visitor even though nothing was actually being
    // filtered out (see contexts/filter-context.tsx's initialFilters).
    expect(hackathon.getAttribute("aria-checked")).toBe("true");
    expect(challenge.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(hackathon);
    expect(hackathon.getAttribute("aria-checked")).toBe("false");
    expect(challenge.getAttribute("aria-checked")).toBe("true");
  });

  it("removes the hide-non-English filter when its chip is dismissed", () => {
    render(
      <TranslationProvider>
        <FilterProvider>
          <FiltersPanel
            uniqueUpcomingLocations={[]}
            uniquePastLocations={[]}
            uniqueTopics={[]}
          />
        </FilterProvider>
      </TranslationProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Filters" }));

    // includeNonEnglish defaults to true (opt-out) - toggling it off is what
    // surfaces the "hidden" chip.
    const languageSwitch = screen.getByRole("checkbox", {
      name: /show non-.* hackathons/i,
    });
    expect(languageSwitch.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(languageSwitch);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    const removeLanguageFilter = screen.getByRole("button", {
      name: /remove non-english hackathons hidden filter/i,
    });
    fireEvent.click(removeLanguageFilter);

    // The Sheet unmounts its content on close (real Radix behavior), so the
    // `languageSwitch` reference captured above is now detached - reopen and
    // re-query, matching what a real user would see, rather than asserting
    // on a stale node that can never reflect this update.
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    expect(
      screen
        .getByRole("checkbox", {
          name: /show non-.* hackathons/i,
        })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(
      screen.queryByRole("button", {
        name: /remove non-english hackathons hidden filter/i,
      }),
    ).toBeNull();
  });

  it("switches between in-person and online events in one tap", () => {
    render(
      <TranslationProvider>
        <FilterProvider>
          <FiltersPanel
            uniqueUpcomingLocations={[]}
            uniquePastLocations={[]}
            uniqueTopics={[]}
          />
        </FilterProvider>
      </TranslationProvider>,
    );
    const pressed = (name: string) =>
      screen.getByRole("button", { name }).getAttribute("aria-pressed");

    expect(pressed("All")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "In person" }));
    expect(pressed("In person")).toBe("true");
    expect(pressed("All")).toBe("false");
  });

  it("toggles the weekend range on and off", () => {
    render(
      <TranslationProvider>
        <FilterProvider>
          <FiltersPanel
            uniqueUpcomingLocations={[]}
            uniquePastLocations={[]}
            uniqueTopics={[]}
          />
        </FilterProvider>
      </TranslationProvider>,
    );
    const weekend = screen.getByRole("button", { name: "This weekend" });

    fireEvent.click(weekend);
    expect(weekend.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(weekend);
    expect(weekend.getAttribute("aria-pressed")).toBe("false");
  });

  it.each([
    ["Monday", 21],
    ["Friday", 25],
    ["Sunday", 27],
  ])("on a %s the weekend is Friday to Sunday", (_day, date) => {
    expect(weekendRange(new Date(2026, 11, date, 15))).toEqual({
      from: new Date(2026, 11, 25),
      to: new Date(2026, 11, 27),
    });
  });
});
