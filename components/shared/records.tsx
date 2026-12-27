import { firstArray, isRecord, pickString } from "@/lib/json";

export function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

// Shared row extraction for every work list (invitations, offers, contracts,
// milestones, proposals, rooms, messages). A response can arrive wrapped as
// { items } or expose the rows directly.
export function itemRows(payload: unknown): Record<string, unknown>[] {
  if (isRecord(payload) && "items" in payload) {
    return firstArray(payload.items, [
      "invitations",
      "offers",
      "contracts",
      "milestones",
      "proposals",
      "rooms",
      "messages",
      "results",
      "items",
      "data",
    ]).filter(isRecord);
  }
  return firstArray(payload, [
    "invitations",
    "offers",
    "contracts",
    "milestones",
    "proposals",
    "rooms",
    "messages",
    "results",
    "items",
    "data",
  ]).filter(isRecord);
}

export function itemId(item: Record<string, unknown>): string {
  return (
    pickString(item, [
      "id",
      "invitation_id",
      "offer_id",
      "contract_id",
      "milestone_id",
      "proposal_id",
      "room_id",
      "uid",
    ]) ?? ""
  );
}

export function itemTitle(item: Record<string, unknown>): string {
  return (
    pickString(item, [
      "title",
      "job_title",
      "name",
      "subject",
      "status_label",
      "status",
    ]) ?? "Untitled"
  );
}
