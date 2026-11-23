#!/usr/bin/env tsx
/**
 * Runs a bounded set of web-search queries (issue #13/#14/#17) and writes
 * whatever plausible event pages they turn up into `hackathon_candidates`
 * as `pending` rows - never directly into `hackathons`. A human reviews
 * each one at /admin before it becomes a real, published event.
 *
 * Manual entry point with a persistent local query budget.
 * Usage:
 *   npx tsx scripts/discover-web-candidates.ts                    # default: 10 queries, 5 results each
 *   npx tsx scripts/discover-web-candidates.ts --max-queries=20
 *   npx tsx scripts/discover-web-candidates.ts --results-per-query=10
 */
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

function parseIntArg(name: string, fallback: number): number {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!arg) return fallback;
  const value = Number.parseInt(arg.split("=")[1], 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

async function main() {
  const { collectWebCandidates } =
    await import("../lib/services/collect-web-candidates");
  const { buildSearchProviderChain } =
    await import("../lib/search/search-provider");
  const { isAutoPublishEligible } =
    await import("../lib/discovery/web-search-candidates");
  const { promoteCandidate } =
    await import("../lib/services/promote-candidate");
  const { FileBudgetTracker } = await import("../lib/discovery/query-budget");

  const maxQueries = parseIntArg("max-queries", 10);
  const resultsPerQuery = parseIntArg("results-per-query", 5);

  const providers = buildSearchProviderChain();
  if (providers.length === 0) {
    console.error(
      "No search provider API keys configured. Set at least one of " +
        "TAVILY_API_KEY / SERPAPI_API_KEY / SERPER_API_KEY in .env.local.",
    );
    process.exitCode = 1;
    return;
  }

  console.log(
    `Using search providers (fallback order): ${providers.map((p) => p.name).join(" -> ")}`,
  );

  // Persistent, file-backed daily query budget (issue #18) - shared across
  // separate invocations of this script on the same UTC day, unlike the
  // in-memory knownUrls skip-list above.
  const budget = new FileBudgetTracker();
  console.log(
    `Web-search query budget (issue #18): ${budget.remaining()} quer${
      budget.remaining() === 1 ? "y" : "ies"
    } remaining today before this run.`,
  );

  const { inserted, stats, queries } = await collectWebCandidates({
    providers,
    maxQueries,
    resultsPerQuery,
    budget,
  });

  console.log(
    `Generated ${queries.length} quer${queries.length === 1 ? "y" : "ies"} ` +
      `(issue #17 - multilingual/site-scoped variants included):`,
  );
  for (const query of queries) {
    console.log(`  - ${query}`);
  }

  console.log(
    `Ran ${stats.queriesRun} quer${stats.queriesRun === 1 ? "y" : "ies"}, ` +
      `saw ${stats.resultsSeen} result(s), skipped ${stats.alreadyKnownSkipped} ` +
      `already-known, dropped ${stats.nonEuropeanDropped} non-European, ` +
      `${stats.evidenceNotFound} had no extractable evidence.`,
  );
  console.log(
    `Fetch outcomes (issue #16): ${stats.blockedByRobots} blocked by robots.txt, ` +
      `${stats.httpErrors} http-error, ${stats.timeouts} timeout, ` +
      `${stats.requiresJs} requires-js, ${stats.invalidUrls} unsafe URL, ` +
      `${stats.extractionErrors} extraction-error, ${stats.fetchErrors} other ` +
      `per-result errors.`,
  );
  if (stats.queriesSkippedForBudget > 0) {
    console.warn(
      `Budget (issue #18): stopped early, ${stats.queriesSkippedForBudget} ` +
        `quer${stats.queriesSkippedForBudget === 1 ? "y" : "ies"} skipped ` +
        `for lack of remaining daily budget.`,
    );
  }
  console.log(
    `Web-search query budget (issue #18): ${budget.remaining()} quer${
      budget.remaining() === 1 ? "y" : "ies"
    } remaining today after this run.`,
  );
  if (stats.queryErrors.length > 0) {
    console.warn(`Query errors:\n${stats.queryErrors.join("\n")}`);
  }

  if (stats.queriesRun > 0 && stats.queryErrors.length === stats.queriesRun) {
    process.exitCode = 1;
  }

  if (inserted.length === 0) {
    console.log("No new candidates inserted.");
    return;
  }

  const trustedCandidates = inserted.filter(isAutoPublishEligible);

  const promotionResults = await Promise.all(
    trustedCandidates.map((candidate) => promoteCandidate(candidate.id)),
  );
  const promoted = promotionResults.filter(
    (result) => result.outcome === "promoted",
  ).length;
  const promotionErrors = promotionResults.filter(
    (result) => result.outcome === "error",
  );

  console.log(
    `Auto-published ${promoted} trusted JSON-LD candidate(s); ` +
      `${inserted.length - promoted} new candidate(s) ` +
      `remain in review at /admin.`,
  );
  if (promotionErrors.length > 0) {
    console.warn(
      `Could not auto-publish ${promotionErrors.length} trusted candidate(s): ` +
        promotionErrors.map((result) => result.message).join("; "),
    );
  }
}

main().catch((error) => {
  console.error("Web-search candidate discovery failed:", error);
  process.exitCode = 1;
});
