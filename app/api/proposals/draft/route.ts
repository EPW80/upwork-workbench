import { draftingAvailability, draftCoverLetter } from "@/lib/ai/draft";
import { jsonError, jsonOk, readJson } from "@/lib/http";

export async function GET() {
  return jsonOk({ drafting: draftingAvailability() });
}

export async function POST(request: Request) {
  try {
    const body = await readJson<{ jobId?: string; provider?: string }>(request);
    if (!body.jobId) {
      throw new Error("Choose a job before drafting a cover letter.");
    }
    return jsonOk(await draftCoverLetter({ jobId: body.jobId, provider: body.provider }));
  } catch (error) {
    return jsonError(error);
  }
}
