import type { Hackathon } from "@/types/hackathon";

export interface HackathonSection {
  /** "now", "open" or a "YYYY-MM" month. */
  key: string;
  hackathons: Hackathon[];
}

function startOfToday(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * Splits an already sorted list into the headings the list view shows.
 *
 * Sorted by start date alone, the upcoming list opened with dozens of online
 * challenges that started months ago and accept entries for weeks, and the
 * next event anyone could travel to was far below. Those go last; events in
 * progress at a real place go first; everything else is grouped by month.
 */
export function groupHackathons(
  hackathons: Hackathon[],
  { separateStarted, now }: { separateStarted: boolean; now: Date },
): HackathonSection[] {
  const today = startOfToday(now);
  const happening: Hackathon[] = [];
  const open: Hackathon[] = [];
  const months = new Map<string, Hackathon[]>();

  for (const hackathon of hackathons) {
    const start = new Date(hackathon.date_start);

    if (separateStarted && start < today) {
      (hackathon.location_type === "online" ? open : happening).push(hackathon);
      continue;
    }

    const key = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`;
    const month = months.get(key);

    if (month) month.push(hackathon);
    else months.set(key, [hackathon]);
  }

  return [
    { key: "now", hackathons: happening },
    ...Array.from(months, ([key, items]) => ({ key, hackathons: items })),
    { key: "open", hackathons: open },
  ].filter((section) => section.hackathons.length > 0);
}

/** Keeps the first `limit` hackathons across all sections. */
export function limitSections(
  sections: HackathonSection[],
  limit: number,
): HackathonSection[] {
  let left = limit;

  return sections.flatMap((section) => {
    const visible = section.hackathons.slice(0, Math.max(left, 0));
    left -= visible.length;
    return visible.length > 0 ? [{ ...section, hackathons: visible }] : [];
  });
}

/**
 * The database recomputes "upcoming" once a day, so an event that ended this
 * morning is still delivered as upcoming until tomorrow. Without an end date
 * an event counts until the end of its first day.
 *
 * An end at exactly midnight UTC is a date without a time (a promoted or
 * hand-edited event), so it lasts through that whole day.
 */
export function hasEnded(hackathon: Hackathon, now: Date): boolean {
  if (hackathon.date_end) {
    const end = new Date(hackathon.date_end);
    const dayMs = 86_400_000;
    if (end.getTime() % dayMs === 0) end.setTime(end.getTime() + dayMs);
    return end < now;
  }
  return new Date(hackathon.date_start) < startOfToday(now);
}
