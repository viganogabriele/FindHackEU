import {
  BaseParser,
  ParsedHackathon,
  DiscoverResult,
  ParseStatus,
  DroppedCounts,
} from "@/lib/parsers/base-parser";
import { europeanCountries } from "@/lib/european-countries";
import {
  MAX_FUTURE_DAYS,
  getMaxFutureCutoff,
} from "@/lib/config/discovery-config";
import { classifyHackathon } from "@/lib/classification/hackathon-classifier";
import { mergeHackathonDuplicates } from "@/lib/dedup/dedupe-hackathons";
import { fetchWithRetry } from "@/lib/http/fetch-with-retry";

interface LumaGeoInfo {
  city?: string;
  country_code?: string;
  city_state?: string;
  region?: string;
}

interface LumaEvent {
  name: string;
  start_at: string;
  end_at: string;
  url: string;
  description?: string;
  geo_address_info?: LumaGeoInfo;
  coordinate?: { latitude?: number; longitude?: number } | null;
  // "public" when anyone can see the address; otherwise the coordinate is
  // deliberately vague and must not be presented as a precise location.
  geo_address_visibility?: string;
  // Explicit top-level signal (NOT inside geo_address_info, and observed
  // directly on live API responses, 2026-09-01 — see issue #21): only
  // "offline" has ever been observed in practice (this endpoint's bounding
  // box appears to only surface in-person events), but "online"/"hybrid"
  // are mapped defensively in case Luma's discover endpoint ever returns
  // them.
  location_type?: "offline" | "online" | "hybrid" | string;
}

interface LumaEventEntry {
  event: LumaEvent;
}

interface LumaApiResponse {
  entries?: LumaEventEntry[];
}

/** Geographic rectangle a Luma query is limited to. */
interface LumaBounds {
  south: number;
  north: number;
  west: number;
  east: number;
}

/**
 * Per-run counters for the existing reject points this file already had
 * (classifier, date window, non-European country) - just surfaced through
 * the return value instead of only console.log/warn (issue #31). No new
 * rejection logic; only counting around what already exists.
 */
interface LumaDropStats {
  excludedPastFutureWindow: number;
  droppedByClassifier: number;
  droppedByCountry: number;
}

// KNOWN RISK (issue #65, decision recorded 2026-09-01): this parser calls
// api.luma.com/discover/get-paginated-events, an unauthenticated, undocumented
// internal endpoint - not Luma's officially supported API
// (public-api.luma.com, which requires a paid Luma Plus subscription with no
// free tier). Luma's own Terms of Service (Acceptable Use) require using only
// "publicly supported interfaces", so this technically conflicts with that
// clause. Accepted as a conscious, monitored trade-off for now because it is
// currently this project's only source with meaningful European coverage -
// see issue #65 for the full reasoning and the conditions for revisiting
// this. Keep request volume low (LUMA_MAX_REQUESTS) and do not treat
// this as a stable, guaranteed-free API.
export class LumaParser extends BaseParser {
  readonly name = "luma";
  readonly enabled = true;

  // Free-text search, not the "tech"/"ai"/"crypto" category feeds this
  // parser used to page through. Measured live on 2026-12-22: 11 category
  // requests read 544 mostly unrelated events (the page cap ended about four
  // weeks ahead) and yielded 20 hackathons, while this search yielded 117.
  // Matching is semantic, so "buildathon"/"hack day" titles come back too.
  private readonly query = "hackathon";

  // Bounding box originale: invariata.
  private readonly bounds = {
    south: 34.800556,
    north: 81.806667,
    west: -31.275,
    east: 69.033333,
  };

  private readonly apiUrl =
    "https://api.luma.com/discover/get-paginated-events";

  // Luma accetta 50 eventi per richiesta.
  private readonly paginationLimit = 50;

  // A search returns at most one page of best matches and reports
  // `has_more: false` even when it had more, so a full page is the only sign
  // of truncation. The area is then split in two and searched again.
  // Below this many hackathons on a full page the rest is filler, meaning
  // the real matches have already all been returned.
  private readonly splitThreshold = 12;

  // Hard ceiling on requests per run, to stay polite with an undocumented
  // endpoint (see the known-risk note above). A normal run uses about half.
  private readonly maxRequests = LumaParser.resolveMaxRequests();

  // Piccolo delay tra le richieste di pagine successive per restare
  // ben al di sotto di eventuali rate limit impliciti di Luma.
  private readonly pageDelayMs = 350;

  private static resolveMaxRequests(): number {
    const parsed = Number.parseInt(process.env.LUMA_MAX_REQUESTS ?? "", 10);

    return Number.isFinite(parsed) && parsed > 0 ? parsed : 40;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  protected async discover(): Promise<DiscoverResult> {
    const errors: string[] = [];
    const eventsByUrl = new Map<string, LumaEventEntry>();
    const queue: LumaBounds[] = [this.bounds];
    let requests = 0;
    let succeeded = 0;

    // Breadth-first, so if the request ceiling is ever hit the whole of
    // Europe has been covered coarsely instead of one corner in detail.
    while (queue.length > 0 && requests < this.maxRequests) {
      const bounds = queue.shift()!;

      if (requests > 0) {
        await this.sleep(this.pageDelayMs);
      }

      requests++;

      try {
        const page = await this.fetchArea(bounds);
        succeeded++;

        for (const entry of page) {
          // Keep malformed entries out of the map; mapEventToHackathon
          // would reject them anyway.
          if (entry?.event?.url) {
            eventsByUrl.set(entry.event.url, entry);
          }
        }

        if (this.isTruncated(page)) {
          queue.push(...this.splitBounds(bounds, page));
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);

        console.error("Error searching Luma area:", bounds, error);
        errors.push(
          `[${bounds.south.toFixed(1)}..${bounds.north.toFixed(1)}, ` +
            `${bounds.west.toFixed(1)}..${bounds.east.toFixed(1)}] ${message}`,
        );
      }
    }

    if (queue.length > 0) {
      errors.push(
        `stopped at the ${this.maxRequests}-request limit with ` +
          `${queue.length} area(s) left to search in detail - some events ` +
          "may be missing this run",
      );
    }

    const stats: LumaDropStats = {
      excludedPastFutureWindow: 0,
      droppedByClassifier: 0,
      droppedByCountry: 0,
    };
    const hackathons = this.deduplicateHackathons(
      this.filterHackathons(Array.from(eventsByUrl.values()), stats),
    );
    const dropped: Required<DroppedCounts> = {
      byClassifier: stats.droppedByClassifier,
      byDateWindow: stats.excludedPastFutureWindow,
      byCountry: stats.droppedByCountry,
    };

    const status: ParseStatus =
      succeeded === 0 ? "failed" : errors.length > 0 ? "partial" : "ok";

    console.log(
      `luma: ${hackathons.length} found in ${requests} request(s) and ` +
        `${eventsByUrl.size} unique event(s), dropped ` +
        `(classifier: ${dropped.byClassifier}, beyond the ${MAX_FUTURE_DAYS}-day ` +
        `window: ${dropped.byDateWindow}, country: ${dropped.byCountry})`,
    );

    return { hackathons, errors, status, dropped };
  }

  /** Whether `page` probably left hackathons out (see `splitThreshold`). */
  private isTruncated(page: LumaEventEntry[]): boolean {
    if (page.length < this.paginationLimit) {
      return false;
    }

    const matches = page.filter(
      ({ event }) =>
        event?.name &&
        classifyHackathon(event.name, event.description ?? "").isHackathon,
    ).length;

    return matches >= this.splitThreshold;
  }

  /**
   * Splits an area through the median event of its page, so dense places
   * (London, Berlin) end up shared between both halves instead of one half
   * being mostly empty sea.
   */
  private splitBounds(
    bounds: LumaBounds,
    page: LumaEventEntry[],
  ): LumaBounds[] {
    const points = page
      .map(({ event }) => event.coordinate)
      .filter(
        (point): point is { latitude: number; longitude: number } =>
          typeof point?.latitude === "number" &&
          typeof point?.longitude === "number",
      );

    if (points.length === 0) {
      return [];
    }

    const latitudes = points.map((p) => p.latitude).sort((a, b) => a - b);
    const longitudes = points.map((p) => p.longitude).sort((a, b) => a - b);
    const middle = Math.floor(points.length / 2);
    const latitudeSpan = latitudes[latitudes.length - 1] - latitudes[0];
    // A degree of longitude is roughly 0.6 of a degree of latitude at
    // Europe's latitudes.
    const longitudeSpan =
      (longitudes[longitudes.length - 1] - longitudes[0]) * 0.6;

    if (longitudeSpan > latitudeSpan) {
      const cut = longitudes[middle];
      // An event stacked exactly on the edge cannot be separated further.
      return cut <= bounds.west || cut >= bounds.east
        ? []
        : [
            { ...bounds, east: cut },
            { ...bounds, west: cut },
          ];
    }

    const cut = latitudes[middle];
    return cut <= bounds.south || cut >= bounds.north
      ? []
      : [
          { ...bounds, north: cut },
          { ...bounds, south: cut },
        ];
  }

  private async fetchArea(bounds: LumaBounds): Promise<LumaEventEntry[]> {
    const params = new URLSearchParams({
      query: this.query,
      south: bounds.south.toString(),
      north: bounds.north.toString(),
      west: bounds.west.toString(),
      east: bounds.east.toString(),
      pagination_limit: this.paginationLimit.toString(),
    });

    // Default timeout/retries of fetchWithRetry: Luma's endpoint is
    // occasionally flaky, and one bad request must not block the pipeline
    // (see issue #30).
    const response = await fetchWithRetry(`${this.apiUrl}?${params}`, {
      headers: {
        Accept: "*/*",
        "User-Agent": "Mozilla/5.0",
        "x-luma-client-type": "luma-web",
        "x-luma-timezone": "Europe/Rome",
      },
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");

      throw new Error(
        `Luma API HTTP ${response.status}${body ? `: ${body}` : ""}`,
      );
    }

    const data: LumaApiResponse = await response.json();

    return Array.isArray(data.entries) ? data.entries : [];
  }

  /**
   * Hackathon classification is delegated to the shared, multilingual,
   * score-based classifier in `lib/classification/hackathon-classifier.ts`
   * (see issue #7). Every decision — accepted, rejected, or borderline —
   * is logged with its score and reason so classification quality can be
   * audited and tuned later against real data (issue #38).
   */
  private filterHackathons(
    events: LumaEventEntry[],
    stats: LumaDropStats,
  ): ParsedHackathon[] {
    const hackathons = events
      .filter((entry) => {
        const isHack = this.isHackathon(entry.event);

        if (!isHack) {
          stats.droppedByClassifier++;
        }

        return isHack;
      })
      .map((entry) => this.mapEventToHackathon(entry, stats))
      .filter((hackathon): hackathon is ParsedHackathon => hackathon !== null);

    // Observability for issue #5 / #31: this doesn't drop anything (a
    // hackathon with a city but no resolved country still gets a shot at
    // geocoding in LocationEnhancementService), but it makes visible how
    // often Luma's own metadata leaves the country undetermined, which is
    // the gap this issue targets.
    const undeterminedWithCity = hackathons.filter(
      (h) => h.city && !h.country_code,
    ).length;

    if (undeterminedWithCity > 0) {
      console.log(
        `Luma: ${undeterminedWithCity} hackathon(s) have a city but no country_code yet ` +
          `(pending geocoding in LocationEnhancementService).`,
      );
    }

    return hackathons;
  }

  private isHackathon(event: LumaEvent): boolean {
    const title = event?.name || "";

    if (!this.normalizeSearchText(title)) {
      return false;
    }

    const result = classifyHackathon(title, event?.description || "");

    if (result.decision === "borderline") {
      console.warn(
        `Luma classifier BORDERLINE (score ${result.score}) for "${title}": ${result.reason}`,
      );
    } else {
      console.log(
        `Luma classifier ${result.decision.toUpperCase()} (score ${result.score}) for "${title}": ${result.reason}`,
      );
    }

    return result.isHackathon;
  }

  private normalizeSearchText(value: string): string {
    return value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[–—]/g, "-")
      .replace(/[’']/g, "'")
      .replace(/\s+/g, " ")
      .trim();
  }

  private mapEventToHackathon(
    entry: LumaEventEntry,
    stats: LumaDropStats,
  ): ParsedHackathon | null {
    try {
      const event = entry.event;

      if (!event?.name || !event?.start_at || !event?.url) {
        return null;
      }

      const geo = event.geo_address_info || {};
      const dates = this.formatDate(event.start_at, event.end_at);

      // Filtra solo eventi futuri.
      const now = new Date();

      if (dates.start < now) {
        return null;
      }

      // Scarta eventi oltre la finestra di ricerca futura configurata
      // (vedi lib/config/discovery-config.ts). Senza questo limite,
      // l'orizzonte di ricerca dipende solo dall'ordinamento interno di
      // Luma, che non è né configurabile né documentato.
      if (dates.start > getMaxFutureCutoff(now)) {
        stats.excludedPastFutureWindow++;
        return null;
      }

      let city = europeanCountries.normalizeCity(geo.city);

      // Check the EXPLICIT geo.country_code field, and only that field,
      // before any fallback runs. Two bugs found in code review, both
      // fixed by this ordering/scoping:
      //
      // 1. This used to only run `if (!country_code)` AFTER the
      //    region/city_state fallbacks below - so an explicit non-European
      //    country_code (e.g. "US") could be silently overwritten by an
      //    unrelated European-sounding `region` string (e.g. "France")
      //    before this check ever saw the original signal. Checking
      //    geo.country_code first, unconditionally, means a real
      //    contradiction in the source's own data can never be hidden by
      //    a later fallback.
      // 2. This used to also run classifyCountryCode() against `region`
      //    and the last city_state segment - both free text, not
      //    guaranteed to be country codes at all. A US state abbreviation
      //    like "NY" would classify as "non_european" under the same
      //    2-letter heuristic, causing a false drop. classifyCountryCode()
      //    is now applied only to geo.country_code, the one field Luma's
      //    API contract actually documents as a country code.
      if (
        europeanCountries.classifyCountryCode(geo.country_code) ===
        "non_european"
      ) {
        stats.droppedByCountry++;
        console.log(
          `Dropping Luma event "${event.name}": explicit country_code ${geo.country_code} is not European.`,
        );
        return null;
      }

      let country_code = europeanCountries.normalizeCountry(geo.country_code);

      // Fallback per dati incompleti.
      if (!city && geo.city_state) {
        const parts = geo.city_state.split(",").map((part) => part.trim());

        if (parts.length >= 1) {
          city = europeanCountries.normalizeCity(parts[0]);
        }
      }

      if (!country_code) {
        country_code = europeanCountries.normalizeCountry(geo.region);

        if (!country_code && geo.city_state) {
          const parts = geo.city_state.split(",").map((part) => part.trim());

          if (parts.length >= 2) {
            country_code = europeanCountries.normalizeCountry(
              parts[parts.length - 1],
            );
          }
        }
      }

      // Se il paese è determinato ma non europeo, scarta. Nota: dato che
      // normalizeCountry() restituisce solo codici europei conosciuti (o
      // undefined), questo ramo copre solo il caso di un country_code già
      // normalizzato che risultasse comunque non valido; è tenuto come
      // difesa in profondità.
      if (
        country_code &&
        !europeanCountries.isValidEuropeanCountry(country_code)
      ) {
        stats.droppedByCountry++;
        console.log(
          `Dropping Luma event "${event.name}": explicit country_code ${country_code} is not European.`,
        );
        return null;
      }

      // Se il country_code arriva direttamente dai dati strutturati della
      // fonte (country_code, region o la parte finale di city_state), è
      // "high confidence". Se non è ancora determinato ma abbiamo una
      // città, proviamo un'inferenza euristica gratuita da nomi di città
      // noti (con supporto multilingua/diacritici, vedi
      // lib/european-countries.ts) prima di lasciare il completamento al
      // geocoding a pagamento in LocationEnhancementService (issue #5).
      let location_confidence: ParsedHackathon["location_confidence"] =
        country_code ? "high" : undefined;

      if (!country_code && city) {
        const inferredCountry = europeanCountries.inferCountryFromCity(city);

        if (inferredCountry) {
          country_code = inferredCountry;
          location_confidence = "low";
        }
      }

      return {
        name: event.name.replace(/\|/g, "-"),
        city,
        country_code,
        location_confidence,
        location_type: this.mapLocationType(
          event.location_type,
          city,
          country_code,
        ),
        date_start: dates.start,
        date_end: dates.end,
        ...this.publicCoordinates(event),
        topics: this.extractTopics(event.name, event.description),
        url: `https://luma.com/${event.url}`,
        source: "luma",
      };
    } catch (error) {
      console.error("Error mapping Luma event:", error);
      return null;
    }
  }

  /**
   * Luma already sends the exact coordinates of a public address, which
   * saves a paid geocoding call and is more precise than a city centre.
   */
  private publicCoordinates(
    event: LumaEvent,
  ): Pick<ParsedHackathon, "latitude" | "longitude"> {
    const { latitude, longitude } = event.coordinate ?? {};

    return event.geo_address_visibility === "public" &&
      typeof latitude === "number" &&
      typeof longitude === "number"
      ? { latitude, longitude }
      : {};
  }

  /**
   * Maps Luma's own explicit `event.location_type` field to this project's
   * `physical | online | hybrid | tbd` enum (issue #21). "offline" is the
   * only value observed live so far, but "online"/"hybrid" are handled in
   * case Luma's discover endpoint ever surfaces them. When the field is
   * absent entirely, fall back to whether this run's own geo resolution
   * (city/country_code, populated above from geo_address_info and possibly
   * later by LocationEnhancementService's geocoding) ever resolved a real
   * place - "tbd" otherwise. Never inferred as "online" without an
   * explicit signal, per issue #21's own instruction not to guess.
   */
  private mapLocationType(
    rawLocationType: string | undefined,
    city: string | undefined,
    country_code: string | undefined,
  ): ParsedHackathon["location_type"] {
    if (rawLocationType === undefined) {
      return city || country_code ? "physical" : "tbd";
    }

    switch (rawLocationType?.toLowerCase()) {
      case "online":
        return "online";
      case "hybrid":
        return "hybrid";
      case "offline":
        return "physical";
      default:
        // City/country metadata alone cannot override an explicit unknown
        // value. Keep it reviewable rather than silently promoting it to
        // "physical" or "online".
        return "tbd";
    }
  }

  /**
   * Collapses the same event published under two Luma URLs. Previously an
   * exact `name + full ISO timestamp` key (case-sensitive) — replaced with
   * the shared normalized-URL + fuzzy-title-aware matcher (see issue #22)
   * so minor formatting differences (URL tracking params, casing) don't
   * produce duplicate entries within this single source either.
   */
  private deduplicateHackathons(
    hackathons: ParsedHackathon[],
  ): ParsedHackathon[] {
    return mergeHackathonDuplicates(hackathons);
  }
}
