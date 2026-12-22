"use client";

import { useState, type ReactNode } from "react";
import { LocateFixed } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFilters, type EventFormat } from "@/contexts/filter-context";
import { useTranslation } from "@/contexts/translation-context";

const FORMATS: EventFormat[] = ["all", "in-person", "online"];
const NEAR_ME_RADIUS_KM = 100;

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Friday to Sunday: many weekend hackathons open on Friday evening. */
export function weekendRange(now: Date): { from: Date; to: Date } {
  const daysSinceMonday = (now.getDay() + 6) % 7;
  const friday = addDays(now, 4 - daysSinceMonday);
  return { from: friday, to: addDays(friday, 2) };
}

/** The questions most visitors arrive with, one tap away from the list. */
export function QuickFilters() {
  const { filters, updateFilter } = useFilters();
  const { t } = useTranslation();
  const [locating, setLocating] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);

  const isRange = ({ from, to }: { from: Date; to: Date }) =>
    filters.dateRange?.from?.getTime() === from.getTime() &&
    filters.dateRange?.to?.getTime() === to.getTime();
  const toggleRange = (range: { from: Date; to: Date }) =>
    updateFilter("dateRange", isRange(range) ? undefined : range);

  const now = new Date();
  const weekend = weekendRange(now);
  const next30 = { from: addDays(now, 0), to: addDays(now, 30) };
  const nearMe = Boolean(filters.radius?.fromDevice);

  const toggleNearMe = () => {
    setLocationFailed(false);
    if (nearMe) return updateFilter("radius", null);
    if (!navigator.geolocation) return setLocationFailed(true);

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        updateFilter("radius", {
          query: t("quick.yourLocation"),
          latitude: coords.latitude,
          longitude: coords.longitude,
          radiusKm: NEAR_ME_RADIUS_KM,
          fromDevice: true,
        });
      },
      () => {
        setLocating(false);
        setLocationFailed(true);
      },
      { maximumAge: 600_000, timeout: 10_000 },
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div
          className="inline-flex items-center rounded-md border bg-muted/30 p-1"
          role="group"
          aria-label={t("format.label")}
        >
          {FORMATS.map((format) => (
            <Button
              key={format}
              variant={filters.format === format ? "secondary" : "ghost"}
              size="sm"
              className="h-10 sm:h-8"
              aria-pressed={filters.format === format}
              onClick={() => updateFilter("format", format)}
            >
              {t(`format.${format}`)}
            </Button>
          ))}
        </div>
        {/* One swipeable row on a phone, so the list starts higher up. */}
        <div className="-mx-4 flex max-w-[100vw] gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {filters.status === "upcoming" && (
            <>
              <Pill
                pressed={isRange(weekend)}
                onClick={() => toggleRange(weekend)}
              >
                {t("quick.weekend")}
              </Pill>
              <Pill
                pressed={isRange(next30)}
                onClick={() => toggleRange(next30)}
              >
                {t("quick.next30")}
              </Pill>
            </>
          )}
          <Pill pressed={nearMe} disabled={locating} onClick={toggleNearMe}>
            <LocateFixed
              className={locating ? "motion-safe:animate-pulse" : undefined}
              aria-hidden="true"
            />
            {t("quick.nearMe")}
          </Pill>
        </div>
      </div>
      {locationFailed && (
        <p className="text-sm text-destructive" role="alert">
          {t("quick.nearMeError")}
        </p>
      )}
    </div>
  );
}

function Pill({
  pressed,
  disabled,
  onClick,
  children,
}: {
  pressed: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant={pressed ? "default" : "outline"}
      size="sm"
      className="h-10 rounded-full sm:h-9"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
