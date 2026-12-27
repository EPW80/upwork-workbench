import { jsonError, jsonOk } from "@/lib/http";
import { cacheClear } from "@/lib/mcp/cache";
import { getDashboard } from "@/lib/mcp/upwork";

export async function GET(request: Request) {
  try {
    // ?refresh=1 drops the shared MCP cache so the dashboard loads fresh.
    const refresh = new URL(request.url).searchParams.get("refresh");
    if (refresh === "1") cacheClear();
    return jsonOk(await getDashboard());
  } catch (error) {
    return jsonError(error);
  }
}
