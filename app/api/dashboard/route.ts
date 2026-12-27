import { jsonError, jsonOk } from "@/lib/http";
import { getDashboard } from "@/lib/mcp/upwork";

export async function GET(request: Request) {
  try {
    const refresh = new URL(request.url).searchParams.get("refresh");
    return jsonOk(await getDashboard(refresh === "1"));
  } catch (error) {
    return jsonError(error);
  }
}
