import { cacheClear, cacheGet, cacheWriter, sweepCache } from "@/lib/mcp/cache";
import {
  AuthError,
  DeliveryUncertainError,
  ValidationError,
  VaultError,
} from "@/lib/errors";
import { extractPreview } from "@/lib/mcp/parse";
import {
  callUpwork,
  previewLedger,
  refreshAccounts,
  sessionStatus,
} from "@/lib/mcp/session";
import {
  AccountMismatchError,
  requireConfirmation,
} from "@/lib/security/confirm-gate";
import { isRecord, pickString } from "@/lib/json";

export const OFFER_ACTIONS = ["accept", "decline", "request_changes"] as const;

// Cached reads belong to one signed-in account. Without the scope, switching
// accounts serves the previous account's dashboard until the TTL expires.
function scopeKey(scope: string | undefined, name: string): string {
  return `${scope ?? "none"}:${name}`;
}

function invalidateCache(): void {
  cacheClear();
}

async function cachedCall(
  scope: string | undefined,
  name: string,
  tool: string,
  args: Record<string, unknown>,
) {
  sweepCache();
  const key = scopeKey(scope, name);
  const hit = cacheGet<unknown>(key);
  if (hit !== undefined) return hit;
  const cacheSet = cacheWriter();
  const payload = await callUpwork(tool, args, { accountId: scope });
  cacheSet(key, payload.data);
  return payload.data;
}

export async function getDashboard() {
  const status = await sessionStatus();
  const data = await cachedCall(
    status.selectedAccount?.orgUid,
    "dashboard",
    "get_freelancer_dashboard",
    { action: "check" },
  );
  return { status, dashboard: data };
}

export async function searchJobs(input: {
  mode?: "smart_search" | "search" | "most_recent";
  query?: string;
  cursor?: string;
}) {
  const mode = input.mode ?? "smart_search";
  if (mode === "search") {
    return (
      await callUpwork("find_jobs", {
        action: "search",
        ...(input.query ? { query: input.query, q: input.query } : {}),
        ...(input.cursor ? { cursor: input.cursor } : {}),
      })
    ).data;
  }

  return (
    await callUpwork("find_jobs", {
      action: "smart_search",
      mode: mode === "most_recent" ? "most_recent" : "best_match",
      ...(input.query ? { query: input.query } : {}),
      ...(input.cursor ? { cursor: input.cursor } : {}),
    })
  ).data;
}

export async function getSavedJobs() {
  return (await callUpwork("find_saved_jobs", { action: "list" })).data;
}

export async function getJob(id: string) {
  return (
    await callUpwork("find_jobs", {
      action: "get",
      id,
      job_id: id,
    })
  ).data;
}

async function accountForWrite(accountId?: string): Promise<string> {
  const status = await sessionStatus();
  if (status.error) throw new VaultError(status.error);
  if (!status.connected) throw new AuthError();
  const selected = status.selectedAccount?.orgUid;
  if (!selected)
    throw new ValidationError("Select a freelancer account first.");
  if (accountId && selected !== accountId) throw new AccountMismatchError();
  return selected;
}

export async function saveJob(
  jobId: string,
  confirmed: unknown,
  accountId?: string,
) {
  requireConfirmation(confirmed);
  const id = jobId.trim();
  if (!id) throw new ValidationError("Choose a job to save.");
  const account = await accountForWrite(accountId);
  const payload = await callUpwork(
    "save_job",
    { action: "save", job_id: id, id },
    { accountId: account },
  );
  invalidateCache();
  return payload.data;
}

export async function getProfileBundle() {
  const status = await sessionStatus();
  const role = status.selectedAccount?.role;
  if (role === "FL_AGENCY") {
    const [agency, financials] = await Promise.all([
      callUpwork("get_agency", { action: "get_profile" }),
      callUpwork("get_freelancer_financials", { action: "connects_balance" }),
    ]);
    return {
      profile: agency.data,
      highlights: null,
      connects: financials.data,
      financials: financials.data,
    };
  }

  const [profile, highlights, connects, financials] = await Promise.all([
    callUpwork("get_profile", { action: "get" }),
    callUpwork("get_profile", { action: "list_highlights" }),
    callUpwork("get_profile", { action: "connects_balance" }),
    callUpwork("get_freelancer_financials", { action: "summary" }).catch(
      async () => callUpwork("get_freelancer_financials", {}),
    ),
  ]);

  return {
    profile: profile.data,
    highlights: highlights.data,
    connects: connects.data,
    financials: financials.data,
  };
}

export async function listProposals() {
  return (
    await callUpwork("list_freelancer_proposals", {
      action: "list",
    })
  ).data;
}

export async function listInvitations() {
  return (
    await callUpwork("list_freelancer_proposals", {
      action: "invitations",
    })
  ).data;
}

export async function prepareProposal(jobRef: string) {
  const job = await getJob(jobRef);
  const jobRecord = isRecord(job) ? job : {};
  const numericId =
    pickString(jobRecord, ["id", "job_id", "numeric_id"]) ?? jobRef;

  const [invitations, proposals, profile] = await Promise.all([
    listInvitations(),
    listProposals(),
    getProfileBundle(),
  ]);

  return {
    job,
    numericId,
    invitations,
    proposals,
    profile,
  };
}

function rememberIfPreview(
  ledger: ReturnType<typeof previewLedger>,
  data: unknown,
  accountId: string,
  target: string,
) {
  const extracted = extractPreview(data);
  if (extracted.previewId && extracted.type) {
    ledger.remember({
      previewId: extracted.previewId,
      type: extracted.type,
      accountId,
      createdAt: Date.now(),
      target,
    });
  }
  return { data, preview: extracted };
}

export async function previewProposal(input: {
  jobId: string;
  coverLetter: string;
  chargedAmount: number;
  screeningAnswers?: unknown;
  confirmed?: unknown;
  accountId?: string;
  replacementVerified?: boolean;
}) {
  requireConfirmation(input.confirmed);
  if (!input.coverLetter.trim()) {
    throw new ValidationError(
      "Write a cover letter before creating a proposal preview.",
    );
  }
  if (!Number.isFinite(input.chargedAmount) || input.chargedAmount <= 0) {
    throw new ValidationError("Enter the bid amount you want to submit.");
  }

  const account = await accountForWrite(input.accountId);
  const target = `proposal:${input.jobId}`;
  const ledger = previewLedger();
  ledger.checkReplacement(account, target, input.replacementVerified);
  const payload = await callUpwork(
    "manage_proposals",
    {
      action: "create",
      job_id: input.jobId,
      cover_letter: input.coverLetter,
      charged_amount: input.chargedAmount,
      ...(input.screeningAnswers
        ? { screening_answers: input.screeningAnswers }
        : {}),
    },
    { accountId: account },
  );
  return rememberIfPreview(ledger, payload.data, account, target);
}

export async function confirmPendingPreview(input: {
  previewId: string;
  type: string;
  confirmed?: unknown;
  accountId?: string;
}) {
  requireConfirmation(input.confirmed);
  const account = await accountForWrite(input.accountId);
  const ledger = previewLedger();
  // Reservation is synchronous: a second request cannot dispatch while this
  // one is awaiting the upstream response.
  ledger.reserve(input.previewId, input.type, account, input.confirmed);
  try {
    const payload = await callUpwork(
      "confirm_preview",
      { action: "confirm", preview_id: input.previewId, type: input.type },
      { accountId: account },
    );
    ledger.markConfirmed(input.previewId);
    invalidateCache();
    return payload.data;
  } catch (error) {
    if (error instanceof DeliveryUncertainError) {
      ledger.markUnknown(input.previewId);
    } else {
      // Upwork explicitly rejected the request, or failure happened before
      // dispatch. Requiring the same human confirmation again is intentional.
      ledger.restorePending(input.previewId);
    }
    throw error;
  }
}

export async function respondToInvitation(input: {
  invitationId: string;
  action: "accept_invitation" | "decline_invitation";
  coverLetter?: string;
  chargedAmount?: number;
  confirmed?: unknown;
  accountId?: string;
  replacementVerified?: boolean;
}) {
  requireConfirmation(input.confirmed);
  if (
    input.action !== "accept_invitation" &&
    input.action !== "decline_invitation"
  ) {
    throw new ValidationError("Unsupported invitation action.");
  }
  if (
    input.chargedAmount !== undefined &&
    (!Number.isFinite(input.chargedAmount) || input.chargedAmount <= 0)
  ) {
    throw new ValidationError("Enter the bid amount you want to submit.");
  }
  const account = await accountForWrite(input.accountId);
  const target = `invitation:${input.invitationId}`;
  const ledger = previewLedger();
  ledger.checkReplacement(account, target, input.replacementVerified);
  const payload = await callUpwork(
    "manage_proposals",
    {
      action: input.action,
      invitation_id: input.invitationId,
      id: input.invitationId,
      ...(input.coverLetter ? { cover_letter: input.coverLetter } : {}),
      ...(input.chargedAmount ? { charged_amount: input.chargedAmount } : {}),
    },
    { accountId: account },
  );
  invalidateCache();
  return rememberIfPreview(ledger, payload.data, account, target);
}

export async function listOffers() {
  return (await callUpwork("list_offers", { action: "list" })).data;
}

export async function respondToOffer(input: {
  offerId: string;
  action: string;
  confirmed?: unknown;
  accountId?: string;
  replacementVerified?: boolean;
}) {
  requireConfirmation(input.confirmed);
  if (!OFFER_ACTIONS.includes(input.action as (typeof OFFER_ACTIONS)[number])) {
    throw new ValidationError("Unsupported offer action.");
  }
  const account = await accountForWrite(input.accountId);
  const target = `offer:${input.offerId}`;
  const ledger = previewLedger();
  ledger.checkReplacement(account, target, input.replacementVerified);
  const payload = await callUpwork(
    "respond_to_offer",
    { action: input.action, offer_id: input.offerId, id: input.offerId },
    { accountId: account },
  );
  invalidateCache();
  return rememberIfPreview(ledger, payload.data, account, target);
}

export async function listContracts() {
  return (await callUpwork("list_contracts", { action: "list" })).data;
}

export async function listMilestones(contractId?: string) {
  return (
    await callUpwork("list_milestones", {
      action: "list",
      ...(contractId ? { contract_id: contractId } : {}),
    })
  ).data;
}

export async function submitMilestone(input: {
  milestoneId: string;
  note?: string;
  confirmed?: unknown;
  accountId?: string;
  replacementVerified?: boolean;
}) {
  requireConfirmation(input.confirmed);
  const account = await accountForWrite(input.accountId);
  const target = `milestone:${input.milestoneId}`;
  const ledger = previewLedger();
  ledger.checkReplacement(account, target, input.replacementVerified);
  const payload = await callUpwork(
    "submit_milestones",
    {
      action: "submit",
      milestone_id: input.milestoneId,
      id: input.milestoneId,
      ...(input.note ? { note: input.note, message: input.note } : {}),
    },
    { accountId: account },
  );
  invalidateCache();
  return rememberIfPreview(ledger, payload.data, account, target);
}

export async function getMessages(roomId?: string) {
  if (!roomId) {
    return (await callUpwork("get_messages", { action: "list" })).data;
  }
  return (
    await callUpwork("get_messages", {
      action: "get",
      room_id: roomId,
      id: roomId,
    })
  ).data;
}

export async function sendMessage(input: {
  roomId: string;
  text: string;
  confirmed?: unknown;
  accountId?: string;
}) {
  requireConfirmation(input.confirmed);
  if (!input.text.trim()) {
    throw new ValidationError("Write a message before sending.");
  }
  if (!input.roomId.trim()) {
    throw new ValidationError("A message room is required.");
  }
  const account = await accountForWrite(input.accountId);
  const payload = await callUpwork(
    "send_message",
    {
      action: "send",
      room_id: input.roomId,
      message: input.text,
      text: input.text,
    },
    { accountId: account },
  );
  invalidateCache();
  return payload.data;
}

export async function ensureAccounts() {
  const status = await sessionStatus();
  if (status.live && status.accounts.length === 0) {
    await refreshAccounts();
    return sessionStatus();
  }
  if (!status.live && status.connected) {
    await refreshAccounts();
    return sessionStatus();
  }
  return status;
}
