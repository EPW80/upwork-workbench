import { jsonError, jsonOk } from "@/lib/http";
import { proposalSchema, validatedJson } from "@/lib/validation";
import {
  confirmPendingPreview,
  listProposals,
  prepareProposal,
  previewProposal,
} from "@/lib/mcp/upwork";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const job = url.searchParams.get("job");
    if (job) return jsonOk(await prepareProposal(job));
    return jsonOk({ proposals: await listProposals(url.searchParams.get("cursor") ?? undefined) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await validatedJson(request, proposalSchema);
    if (body.intent === "confirm") {
      return jsonOk({ result: await confirmPendingPreview(body) });
    }
    return jsonOk(await previewProposal(body));
  } catch (error) {
    return jsonError(error);
  }
}
