import { jsonError, jsonOk } from "@/lib/http";
import {
  disconnect,
  ensureAccountsSafe,
} from "@/lib/api-session";

export async function GET() {
  try {
    return jsonOk(await ensureAccountsSafe());
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE() {
  try {
    await disconnect(true);
    return jsonOk({ connected: false });
  } catch (error) {
    return jsonError(error);
  }
}
