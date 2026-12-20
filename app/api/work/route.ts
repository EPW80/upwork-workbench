import { jsonError, jsonOk, readJson } from "@/lib/http";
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
    if (view === "offers") return jsonOk({ items: await listOffers() });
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
    return jsonOk({ items: await listInvitations() });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = await readJson<{
      intent?: string;
      invitationId?: string;
      action?: "accept_invitation" | "decline_invitation" | string;
      coverLetter?: string;
      chargedAmount?: number;
      offerId?: string;
      milestoneId?: string;
      note?: string;
      roomId?: string;
      text?: string;
      confirmed?: boolean;
    }>(request);

    if (body.intent === "invitation") {
      if (!body.invitationId || !body.action) {
        throw new Error("Invitation id and action are required.");
      }
      if (
        body.action !== "accept_invitation" &&
        body.action !== "decline_invitation"
      ) {
        throw new Error("Unsupported invitation action.");
      }
      return jsonOk(
        await respondToInvitation({
          invitationId: body.invitationId,
          action: body.action,
          coverLetter: body.coverLetter,
          chargedAmount: body.chargedAmount,
          confirmed: body.confirmed,
        }),
      );
    }

    if (body.intent === "offer") {
      if (!body.offerId || !body.action) {
        throw new Error("Offer id and action are required.");
      }
      return jsonOk(
        await respondToOffer({
          offerId: body.offerId,
          action: body.action,
          confirmed: body.confirmed,
        }),
      );
    }

    if (body.intent === "milestone") {
      if (!body.milestoneId) throw new Error("Milestone id is required.");
      return jsonOk(
        await submitMilestone({
          milestoneId: body.milestoneId,
          note: body.note,
          confirmed: body.confirmed,
        }),
      );
    }

    if (body.intent === "message") {
      if (!body.roomId) throw new Error("A message room is required.");
      return jsonOk({
        result: await sendMessage({
          roomId: body.roomId,
          text: body.text ?? "",
          confirmed: body.confirmed,
        }),
      });
    }

    throw new Error("Unknown work action.");
  } catch (error) {
    return jsonError(error);
  }
}
