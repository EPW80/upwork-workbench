import { jsonError, jsonOk } from "@/lib/http";
import { getProfileBundle } from "@/lib/mcp/upwork";

export async function GET() {
  try {
    return jsonOk(await getProfileBundle());
  } catch (error) {
    return jsonError(error);
  }
}
