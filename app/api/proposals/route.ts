import { jsonError, jsonOk, readJson } from "@/lib/http";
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
    return jsonOk({ proposals: await listProposals() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson<{
      intent?: "preview" | "confirm";
      jobId?: string;
      coverLetter?: string;
      chargedAmount?: number;
      screeningAnswers?: unknown;
      previewId?: string;
      type?: string;
      confirmed?: boolean;
    }>(request);

    if (body.intent === "confirm") {
      if (!body.previewId || !body.type) {
        throw new Error("Missing preview confirmation details.");
      }
      return jsonOk({
        result: await confirmPendingPreview({
          previewId: body.previewId,
          type: body.type,
          confirmed: body.confirmed,
        }),
      });
    }

    if (!body.jobId || body.chargedAmount === undefined) {
      throw new Error("Job id and bid amount are required.");
    }
    return jsonOk(
      await previewProposal({
        jobId: body.jobId,
        coverLetter: body.coverLetter ?? "",
        chargedAmount: Number(body.chargedAmount),
        screeningAnswers: body.screeningAnswers,
        confirmed: body.confirmed,
      }),
    );
  } catch (error) {
    return jsonError(error);
  }
}
