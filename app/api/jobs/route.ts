import { jsonError, jsonOk } from "@/lib/http";
import { saveJobSchema, validatedJson } from "@/lib/validation";
import { getJob, getSavedJobs, saveJob, searchJobs } from "@/lib/mcp/upwork";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get("id");
    if (id) return jsonOk({ job: await getJob(id) });
    if (url.searchParams.get("saved") === "1") {
      return jsonOk({ jobs: await getSavedJobs() });
    }
    const jobs = await searchJobs({
      mode:
        url.searchParams.get("mode") === "search"
          ? "search"
          : url.searchParams.get("mode") === "most_recent"
            ? "most_recent"
            : "smart_search",
      query: url.searchParams.get("q") ?? undefined,
      cursor: url.searchParams.get("cursor") ?? undefined,
    });
    return jsonOk({ jobs });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await validatedJson(request, saveJobSchema);
    return jsonOk({
      result: await saveJob(body.jobId, body.confirmed, body.accountId),
    });
  } catch (error) {
    return jsonError(error);
  }
}
