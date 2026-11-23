import { normalizeUrl } from "@/lib/dedup/url-normalizer";
import {
  discoverWebCandidates,
  type DiscoveryRunOptions,
} from "@/lib/discovery/web-search-candidates";
import { fetchAllRows } from "@/lib/services/fetch-all-rows";
import { supabaseAdmin } from "@/lib/supabase";
import type { Database } from "@/types/database";

type CandidateRow = Database["public"]["Tables"]["hackathon_candidates"]["Row"];
type InsertedCandidate = Pick<
  CandidateRow,
  | "id"
  | "source"
  | "extraction_method"
  | "has_conflict"
  | "country_code"
  | "date_start"
>;

export async function collectWebCandidates(options: DiscoveryRunOptions) {
  const [hackathons, candidates] = await Promise.all([
    fetchAllRows<{ url: string }>((from, to) =>
      supabaseAdmin
        .from("hackathons")
        .select("url")
        .order("url")
        .range(from, to),
    ),
    fetchAllRows<{ url: string }>((from, to) =>
      supabaseAdmin
        .from("hackathon_candidates")
        .select("url")
        .order("url")
        .order("id")
        .range(from, to),
    ),
  ]);
  const knownUrls = new Set(
    [...hackathons, ...candidates].map(({ url }) => normalizeUrl(url)),
  );
  const discovery = await discoverWebCandidates({ ...options, knownUrls });

  let inserted: InsertedCandidate[] = [];
  if (discovery.candidates.length > 0) {
    const { data, error } = await supabaseAdmin
      .from("hackathon_candidates")
      // @ts-expect-error - Supabase generated types may not include insert shape
      .upsert(discovery.candidates, {
        onConflict: "url,query",
        ignoreDuplicates: true,
      })
      .select(
        "id, source, extraction_method, has_conflict, country_code, date_start",
      );

    if (error) throw error;
    inserted = data ?? [];
  }

  return { stats: discovery.stats, queries: discovery.queries, inserted };
}
