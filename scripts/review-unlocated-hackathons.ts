#!/usr/bin/env tsx
/**
 * Move already-published in-person events without a known country to the admin
 * Pending tab.
 *
 * New rows are held back by lib/services/publication-gate.ts; this applies the
 * same rule once to the rows published before that existed. Rows an
 * administrator edited by hand are left alone. Nothing is deleted: each one can
 * be approved again from /admin.
 *
 * Safety: defaults to a dry run. Pass --write to persist.
 *
 * Usage:
 *   npx tsx scripts/review-unlocated-hackathons.ts
 *   npx tsx scripts/review-unlocated-hackathons.ts --write
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

interface Row {
  id: string;
  name: string;
  city: string | null;
  country_code: string | null;
  location_type: "physical" | "online" | "hybrid" | "tbd";
  source: string;
}

async function main() {
  const { supabaseAdmin } = await import("../lib/supabase");
  const { fetchAllRows } = await import("../lib/services/fetch-all-rows");
  const { initialModerationState } =
    await import("../lib/services/publication-gate");
  const { setHackathonModerationState } =
    await import("../lib/services/hackathon-moderation");
  const shouldWrite = process.argv.includes("--write");

  const rows = await fetchAllRows<Row>((from, to) =>
    supabaseAdmin
      .from("hackathons")
      .select("id, name, city, country_code, location_type, source")
      .eq("status", "upcoming")
      .eq("moderation_state", "approved")
      .is("archived_at", null)
      .is("manually_edited_at", null)
      .is("country_code", null)
      .order("id", { ascending: true })
      .range(from, to),
  );
  const unlocated = rows.filter(
    (row) =>
      initialModerationState({
        ...row,
        country_code: row.country_code ?? undefined,
      }) === "pending",
  );

  let failures = 0;

  for (const row of unlocated) {
    console.log(`${row.source}\t${row.name}\t${row.city ?? "-"}`);

    if (shouldWrite) {
      const result = await setHackathonModerationState(
        supabaseAdmin,
        row.id,
        "pending",
      );

      if (result.outcome === "error" || result.outcome === "not_found") {
        failures++;
        console.error(`  failed: ${result.message ?? result.outcome}`);
      }
    }
  }

  console.log(
    shouldWrite
      ? `Moved ${unlocated.length - failures}/${unlocated.length} event(s) to Pending.`
      : `${unlocated.length} event(s) would move to Pending. Pass --write to do it.`,
  );

  if (failures > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
