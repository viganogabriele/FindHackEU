import { getScheduledDiscoveryQueries } from "@/lib/discovery/web-search-candidates";
import { buildSearchProviderChain } from "@/lib/search/search-provider";
import { collectWebCandidates } from "@/lib/services/collect-web-candidates";

export const maxDuration = 300;

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("Web discovery cannot run: CRON_SECRET is missing.");
    return Response.json({ error: "Server misconfiguration" }, { status: 500 });
  }
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const providers = buildSearchProviderChain();
  if (providers.length === 0) {
    console.warn(
      "Web discovery cannot run: no search provider key configured.",
    );
    return Response.json(
      { error: "No web search provider configured" },
      { status: 503 },
    );
  }

  try {
    const { stats, inserted } = await collectWebCandidates({
      providers,
      queries: getScheduledDiscoveryQueries(),
      resultsPerQuery: 2,
    });
    const success = stats.queriesRun > stats.queryErrors.length;
    const summary = { success, inserted: inserted.length, ...stats };
    if (stats.queryErrors.length > 0) {
      console.warn(
        "Scheduled web discovery completed with query errors",
        summary,
      );
    } else {
      console.log("Scheduled web discovery completed", summary);
    }
    return Response.json(summary, { status: success ? 200 : 502 });
  } catch (error) {
    console.error("Scheduled web discovery failed", error);
    return Response.json({ error: "Web discovery failed" }, { status: 500 });
  }
}
