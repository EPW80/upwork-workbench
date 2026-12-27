import { draftingAvailability, draftCoverLetter } from "@/lib/ai/draft";
import { jsonError, jsonOk } from "@/lib/http";
import { draftSchema, validatedJson } from "@/lib/validation";

export async function GET() {
  return jsonOk({ drafting: draftingAvailability() });
}

export async function POST(request: Request) {
  try {
    const body = await validatedJson(request, draftSchema);
    return jsonOk(await draftCoverLetter(body));
  } catch (error) {
    return jsonError(error);
  }
}
