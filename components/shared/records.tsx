import { isRecord, pickString } from "@/lib/json";

export function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function record(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

export function displayValue(value: unknown) {
  if (typeof value === "string" || typeof value === "number") return value;
  return pickString(record(value), ["displayValue", "rawValue", "name"]);
}

// Preserve original objects for inspection. Never turn an unrelated array
// (such as warnings) into actionable work items.
export function itemRows(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (!isRecord(payload)) return [];
  if (Array.isArray(payload.pages)) {
    const seen = new Set<string>();
    return payload.pages.flatMap(itemRows).filter(row => {
      const id = itemId(row);
      if (!id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
  for (const key of [
    "invitations", "offers", "contracts", "milestones", "proposals", "rooms",
    "messages", "stories", "results", "items", "data", "vendorProposals",
    "vendorContracts", "offersByAttribute", "edges",
  ]) {
    const child = payload[key];
    if (Array.isArray(child)) {
      return child.filter(isRecord).map(row => isRecord(row.node) ? row.node : row);
    }
    if (isRecord(child)) return itemRows(child);
  }
  return [];
}

export function itemStatus(item: Record<string, unknown>) {
  const keys = ["status_label", "status", "state_label", "state", "context_label"];
  return pickString(item, keys) ?? pickString(record(item.status), keys);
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
      "description",
      "contract_title",
    ]) ?? pickString(record(item.jobPosting), ["title"]) ??
    pickString(record(record(item.marketplaceJobPosting).content), ["title"]) ??
    itemStatus(item) ?? "Untitled"
  );
}
