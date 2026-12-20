import { jsonError, jsonOk } from "@/lib/http";
import { getDashboard } from "@/lib/mcp/upwork";

export async function GET() {
  try {
    return jsonOk(await getDashboard());
  } catch (error) {
    return jsonError(error);
  }
}
