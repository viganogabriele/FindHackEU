import type { ParsedHackathon } from "@/lib/parsers/base-parser";
import type { ModerationState } from "@/lib/services/hackathon-moderation";

/**
 * Sources whose search is already limited to Europe on the map, so an event
 * without a resolved country is still known to be here.
 */
const EUROPE_ONLY_SOURCES = new Set(["luma"]);

type LocatedEvent = Pick<
  ParsedHackathon,
  "location_type" | "country_code" | "source"
>;

/**
 * Whether a newly discovered event may go public straight away.
 *
 * Devpost and similar worldwide sources often give only a venue name
 * ("Drexel University", "Sears Thinkbox"), which neither the country check
 * nor the geocoder can place. Such rows used to be published anyway: on
 * 2026-12-22 the site listed 32 in-person Devpost events and none of them was
 * recognizably in Europe. They now wait in the admin Pending tab, so nothing
 * is lost, but nobody plans a trip around them either.
 */
export function initialModerationState(event: LocatedEvent): ModerationState {
  const needsReview =
    event.location_type === "physical" &&
    !event.country_code &&
    !EUROPE_ONLY_SOURCES.has(event.source);

  return needsReview ? "pending" : "approved";
}
