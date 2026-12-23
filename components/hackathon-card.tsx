"use client";

import { useState, type ReactNode } from "react";
import { useTranslation } from "@/contexts/translation-context";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  CardFooter,
} from "@/components/ui/card";
import {
  MapPin,
  Calendar as CalendarIcon,
  Heart,
  Globe,
  Shuffle,
  CircleHelp,
} from "lucide-react";
import { europeanCountries } from "@/lib/european-countries";
import { getTopicDisplay } from "@/lib/constants/topics";
import { cn } from "@/lib/utils";
import { useBookmarksStore } from "@/lib/bookmarks-store";

/**
 * The subset of a `hackathons` row (see `types/hackathon.ts`) this card
 * needs to render - deliberately smaller than the full `Hackathon` type so
 * it can also be satisfied by a mapped `hackathon_candidates` row, which has
 * a different shape (no `location_type`/`venue`/`is_new`/`notes`, and a
 * nullable `date_start`). A full `Hackathon` is structurally assignable to
 * this type as-is; a candidate needs a small adapter first - see
 * `candidateToHackathonCardData` in
 * `app/admin/candidate-card-data.ts`.
 */
export interface HackathonCardData {
  id: string;
  name: string;
  url?: string;
  date_start: string | null;
  date_end?: string | null;
  city?: string | null;
  country_code?: string | null;
  location_type?: "physical" | "online" | "hybrid" | "tbd";
  topics?: string[] | null;
  notes?: string | null;
  source?: string;
  // Still present in the underlying data/pipeline (see app/api/update) -
  // deliberately no longer rendered as a badge on this card (maintainer
  // feedback: presentation-only removal, not a data change).
  is_new?: boolean;
}

/**
 * Icon + style per `location_type`. Deliberately not color-coded at all
 * (round 2 of the badge redesign, maintainer feedback: "online" still read
 * as a distinct hue and shouldn't) - a location type isn't good, bad, or a
 * category worth its own accent color, so every variant shares one flat,
 * neutral treatment (`bg-muted`/`text-muted-foreground`) and only the icon
 * + label differ. `tbd` keeps a dashed border to read as "unconfirmed"
 * without introducing color. Color is never the only signal either way
 * (WCAG 1.4.1). `physical` isn't listed here: it's implied by the
 * city/country text already shown next to it, so it gets no badge.
 */
const LOCATION_TYPE_BADGE = {
  online: {
    icon: Globe,
    className: "border-transparent bg-muted text-muted-foreground",
  },
  hybrid: {
    icon: Shuffle,
    className: "border-transparent bg-muted text-muted-foreground",
  },
  tbd: {
    icon: CircleHelp,
    className: "border-dashed text-muted-foreground",
  },
} as const;

interface HackathonCardProps {
  hackathon: HackathonCardData;
  /**
   * Footer content, e.g. the public site's Join+Share+Calendar buttons or
   * the admin review queue's Approve/Reject/Edit buttons. Nothing renders
   * below the topics when this is omitted.
   */
  actions?: ReactNode;
  /** Optional metadata row used by compact admin cards. */
  meta?: ReactNode;
  /** Render the card title as the event's external source link. */
  titleLink?: boolean;
  /** Use the tighter spacing needed by the admin review queue. */
  compact?: boolean;
  /** Replace public light-mode topic colors with admin theme tokens. */
  adminTheme?: boolean;
  className?: string;
}

/**
 * The hackathon card used across the public site (issue #93). Extracted out
 * of `components/hackathon-list.tsx`, where this markup used to live inline
 * - moving it here didn't change any classNames/structure so the public
 * site's own cards keep rendering identically; only the footer became a
 * swappable `actions` slot instead of hardcoded Share/Calendar buttons.
 */
export function HackathonCard({
  hackathon,
  actions,
  meta,
  titleLink = false,
  compact = false,
  adminTheme = false,
  className,
}: HackathonCardProps) {
  const { t, formatDateRange } = useTranslation();
  const isBookmarked = useBookmarksStore((state) =>
    state.bookmarkedIds.includes(hackathon.id),
  );
  const toggleBookmark = useBookmarksStore((state) => state.toggleBookmark);
  const locationType = hackathon.location_type ?? "tbd";

  return (
    <Card
      className={cn(
        "flex h-full flex-col border-border/80 transition-all duration-200 hover:border-border hover:shadow-md",
        compact && "gap-1 py-1",
        className,
      )}
    >
      <CardHeader className={cn(compact && "gap-1.5 px-4 py-2.5")}>
        <div className="flex items-start justify-between gap-2">
          <CardTitle
            className={cn(
              "line-clamp-2 flex-1 leading-snug tracking-tight",
              compact && "text-[0.9375rem]",
            )}
          >
            {titleLink && hackathon.url ? (
              <a
                href={hackathon.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                {hackathon.name}
              </a>
            ) : (
              hackathon.name
            )}
          </CardTitle>
          {/*
            The bookmark button's own hit-area (p-1.5 + a size-5 icon = 32px)
            is taller than a single line of the title text next to it, so
            top-aligning the two by their box edges (items-start on the row)
            left the heart visibly floating above the title's cap-height -
            most noticeable on a short, one-line title. Negative margins
            here pull the button's padding back into the title's own line
            box so the icon glyph (not the invisible padding around it)
            lines up with the first line of text, for both a one-line and a
            two-line (line-clamp-2) title - the hit target stays full size
            for touch/pointer users, only the visual alignment changes.
          */}
          {!adminTheme && !compact && (
            <button
              type="button"
              onClick={() => toggleBookmark(hackathon.id)}
              aria-label={t(isBookmarked ? "bookmark.remove" : "bookmark.add", {
                name: hackathon.name,
              })}
              aria-pressed={isBookmarked}
              title={t(isBookmarked ? "bookmark.remove" : "bookmark.add", {
                name: hackathon.name,
              })}
              className="-mt-1.5 -mr-1.5 shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Heart
                className={cn(
                  "size-5",
                  isBookmarked && "fill-current text-red-500",
                )}
                aria-hidden="true"
              />
            </button>
          )}
        </div>
        {meta}
        {hackathon.notes && hackathon.notes.trim() && (
          <CardDescription className="line-clamp-2">
            {hackathon.notes}
          </CardDescription>
        )}
      </CardHeader>

      <CardContent
        className={cn("flex-1 space-y-4", compact && "space-y-2 px-4 py-2")}
      >
        <div className="space-y-2">
          <div
            className={cn(
              // Was `flex-nowrap`: on a narrow card the date and the
              // location stayed on one line and both truncated to about
              // half ("10 Oct - 1..." / "Amster... IT"), which loses the
              // two things the card exists to tell you. They now wrap when
              // they don't fit and sit side by side again as soon as they
              // do - `gap-y-1.5` was already here for exactly that case.
              "flex flex-row flex-wrap items-center gap-x-3 gap-y-1.5",
              compact && "gap-x-2",
            )}
          >
            {hackathon.date_start && (
              <div
                className={cn(
                  "flex min-w-0 shrink items-center gap-2 text-sm text-muted-foreground",
                  compact && "text-xs leading-5",
                )}
              >
                <CalendarIcon className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {formatDateRange(hackathon.date_start, hackathon.date_end)}
                </span>
              </div>
            )}
            {(hackathon.city || hackathon.country_code) && (
              <div
                className={cn(
                  "flex min-w-0 shrink items-center gap-2 text-sm text-muted-foreground",
                  compact && "text-xs leading-5",
                )}
              >
                <MapPin className="h-4 w-4 shrink-0" />
                <span className="truncate">
                  {europeanCountries.formatLocation(
                    hackathon.city,
                    hackathon.country_code,
                  )}{" "}
                  {hackathon.country_code &&
                    europeanCountries.getCountryEmoji(hackathon.country_code)}
                </span>
              </div>
            )}
            {/* An online event can carry its organizer's country, and showing
                only that made it look like something to travel to. An event in
                person without a known place says so instead of leaving a gap. */}
            {(locationType === "online" || locationType === "hybrid") && (
              <LocationTypeBadge type={locationType} />
            )}
            {(locationType === "physical" || locationType === "tbd") &&
              !hackathon.city &&
              !hackathon.country_code && <LocationTypeBadge type="tbd" />}
          </div>
          {!adminTheme && !compact && (
            <HackathonTiming
              start={hackathon.date_start}
              end={hackathon.date_end}
              source={hackathon.source}
            />
          )}
        </div>

        {hackathon.topics && hackathon.topics.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {hackathon.topics
              .slice(0, 4)
              .map((topic: string, index: number) => {
                const topicConfig = getTopicDisplay(topic);
                return (
                  <Badge
                    key={`${topic}-${index}`}
                    variant="outline"
                    className={cn(
                      "topic-chip",
                      adminTheme ? "admin-topic-badge" : topicConfig.color,
                    )}
                  >
                    {topicConfig.label}
                  </Badge>
                );
              })}
            {hackathon.topics.length > 4 && (
              <Badge variant="outline" className="topic-chip topic-chip-more">
                {`+${hackathon.topics.length - 4} ${t("topics.more")}`}
              </Badge>
            )}
          </div>
        )}
      </CardContent>

      {actions && (
        <CardFooter
          className={cn(
            "flex flex-col gap-2",
            compact && "flex-row gap-2 border-t border-border/70 px-4 py-2.5",
          )}
        >
          {actions}
        </CardFooter>
      )}
    </Card>
  );
}

const SOURCE_NAMES: Record<string, string> = {
  luma: "Luma",
  devfolio: "Devfolio",
  mlh: "MLH",
  ethglobal: "ETHGlobal",
  eventbrite: "Eventbrite",
  devpost: "Devpost",
};

/** "in 12 days · Luma": how soon it is, and which site "Join" opens. */
function HackathonTiming({
  start,
  end,
  source,
}: {
  start: string | null;
  end?: string | null;
  source?: string;
}) {
  const { t, locale } = useTranslation();
  const [today] = useState(() => new Date());
  const relativeDay = (value: string) => {
    const date = new Date(value);
    const midnight = (d: Date) =>
      Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    const days = Math.round((midnight(date) - midnight(today)) / 86_400_000);
    const label = new Intl.RelativeTimeFormat(locale, {
      numeric: "auto",
    }).format(days, "day");
    return { days, label };
  };

  const starts = start ? relativeDay(start) : null;
  const ends = end ? relativeDay(end) : null;
  // Further away than this, the date above says it better.
  const isSoon = (days: number) => days >= 0 && days <= 30;
  const timing =
    starts && isSoon(starts.days)
      ? starts.label
      : starts && starts.days < 0 && ends && isSoon(ends.days)
        ? t("card.ends", { when: ends.label })
        : null;
  const parts = [timing, source && SOURCE_NAMES[source]].filter(Boolean);

  return parts.length > 0 ? (
    <p className="text-xs text-muted-foreground">{parts.join(" · ")}</p>
  ) : null;
}

function LocationTypeBadge({ type }: { type: "online" | "hybrid" | "tbd" }) {
  const { t } = useTranslation();
  const { icon: Icon, className } = LOCATION_TYPE_BADGE[type];
  const label =
    type === "online"
      ? t("location.online")
      : type === "hybrid"
        ? t("location.hybrid")
        : t("location.tbd");
  return (
    <Badge
      variant="outline"
      className={cn("rounded-full text-xs font-medium", className)}
    >
      <Icon className="size-3" aria-hidden="true" />
      {label}
    </Badge>
  );
}
