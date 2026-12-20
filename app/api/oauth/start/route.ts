import { jsonError, jsonOk } from "@/lib/http";
import { startOAuth } from "@/lib/mcp/session";

export async function POST() {
  try {
    return jsonOk(await startOAuth());
  } catch (error) {
    return jsonError(error, "Could not start Upwork sign-in.");
  }
}
