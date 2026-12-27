import { jsonError, jsonOk } from "@/lib/http";
import { validatedJson, workSchema } from "@/lib/validation";
import {
  getMessages,
  listContracts,
  listInvitations,
  listMilestones,
  listOffers,
  respondToInvitation,
  respondToOffer,
  sendMessage,
  submitMilestone,
} from "@/lib/mcp/upwork";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const view = url.searchParams.get("view") ?? "invitations";
    if (view === "offers") {
      const page = url.searchParams.get("page");
      return jsonOk({ items: await listOffers(page === null ? undefined : Number(page)) });
    }
    if (view === "contracts") return jsonOk({ items: await listContracts() });
    if (view === "milestones") {
      return jsonOk({
        items: await listMilestones(url.searchParams.get("contractId") ?? undefined),
      });
    }
    if (view === "messages") {
      return jsonOk({
        items: await getMessages(url.searchParams.get("roomId") ?? undefined),
      });
    }
    return jsonOk({ items: await listInvitations(url.searchParams.get("cursor") ?? undefined) });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await validatedJson(request, workSchema);
    switch (body.intent) {
      case "invitation":
        return jsonOk(await respondToInvitation(body));
      case "offer":
        return jsonOk(await respondToOffer(body));
      case "milestone":
        return jsonOk(await submitMilestone(body));
      case "message":
        return jsonOk({ result: await sendMessage(body) });
    }
  } catch (error) {
    return jsonError(error);
  }
}
