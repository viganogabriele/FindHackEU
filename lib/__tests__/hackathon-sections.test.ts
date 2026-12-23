import { describe, expect, it } from "vitest";
import {
  groupHackathons,
  hasEnded,
  limitSections,
} from "@/lib/hackathon-sections";
import type { Hackathon } from "@/types/hackathon";

const now = new Date(2026, 11, 22, 15);

function event(
  id: string,
  start: Date,
  location_type: Hackathon["location_type"] = "physical",
  end?: Date,
) {
  return {
    id,
    name: id,
    date_start: start.toISOString(),
    date_end: end?.toISOString() ?? null,
    location_type,
  } as Hackathon;
}

const list = [
  event("old-online", new Date(2026, 1, 1), "online"),
  event("yesterday-berlin", new Date(2026, 11, 21, 10)),
  event("this-morning", new Date(2026, 11, 22, 9)),
  event("january-a", new Date(2027, 0, 9)),
  event("january-b", new Date(2027, 0, 20), "online"),
];

const shape = (sections: ReturnType<typeof groupHackathons>) =>
  sections.map(({ key, hackathons }) => [key, hackathons.map(({ id }) => id)]);

describe("groupHackathons", () => {
  it("puts running events first and long-running online ones last", () => {
    expect(
      shape(groupHackathons(list, { separateStarted: true, now })),
    ).toEqual([
      ["now", ["yesterday-berlin"]],
      ["2026-12", ["this-morning"]],
      ["2027-01", ["january-a", "january-b"]],
      ["open", ["old-online"]],
    ]);
  });

  it("only groups by month for past events", () => {
    const sections = groupHackathons(list, { separateStarted: false, now });
    expect(sections.map(({ key }) => key)).toEqual([
      "2026-02",
      "2026-12",
      "2027-01",
    ]);
  });
});

it("limits across sections and leaves no empty heading", () => {
  const sections = groupHackathons(list, { separateStarted: true, now });
  expect(shape(limitSections(sections, 3))).toEqual([
    ["now", ["yesterday-berlin"]],
    ["2026-12", ["this-morning"]],
    ["2027-01", ["january-a"]],
  ]);
});

it("recognizes events that are over", () => {
  const start = new Date(2026, 11, 22, 9);
  expect(hasEnded(event("a", start), now)).toBe(false);
  expect(
    hasEnded(event("b", start, "physical", new Date(2026, 11, 22, 12)), now),
  ).toBe(true);
  expect(hasEnded(event("c", new Date(2026, 11, 21, 9)), now)).toBe(true);
});

it("keeps an event with a date-only end for that whole day", () => {
  const start = new Date("2026-12-20T00:00:00Z");
  const today = event("d", start, "physical", new Date("2026-12-22T00:00:00Z"));
  expect(hasEnded(today, new Date("2026-12-22T15:00:00Z"))).toBe(false);
  expect(hasEnded(today, new Date("2026-12-23T01:00:00Z"))).toBe(true);
});
