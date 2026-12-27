import { useState } from "react";
import { upworkFinalizeUrl } from "@/lib/mcp/parse";
import { isRecord } from "@/lib/json";
import { jobId, jobIsFixedPrice } from "@/lib/ui-jobs";
import {
  EMPTY_FIXED_PRICE_TERMS,
  fixedTermsFromDraft,
  type FixedPriceTermsDraft,
} from "@/components/views/FixedPriceTermsFields";
import { ApiError } from "@/components/shared/api";
import { itemId } from "@/components/shared/records";
import type { JobSearch } from "@/components/hooks/useJobSearch";
import type { WorkList } from "@/components/hooks/useWorkList";
import type { WorkbenchSession } from "@/components/hooks/useWorkbenchSession";

export type PreviewState = {
  previewId?: string;
  type?: string;
  data: unknown;
  state: "pending" | "confirmed" | "unknown";
  milestoneId?: string;
};

type ConfirmationsOptions = {
  session: WorkbenchSession;
  search: JobSearch;
  work: WorkList;
};

export function useConfirmations({ session, search, work }: ConfirmationsOptions) {
  const [coverLetter, setCoverLetter] = useState("");
  const [bid, setBid] = useState("");
  const [fixedTerms, setFixedTerms] = useState<FixedPriceTermsDraft>(
    EMPTY_FIXED_PRICE_TERMS,
  );
  const [reviewed, setReviewed] = useState(false);
  const [saveReviewed, setSaveReviewed] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [confirmReady, setConfirmReady] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [messageReviewed, setMessageReviewed] = useState(false);
  const [milestoneReviewed, setMilestoneReviewed] = useState<
    Record<string, boolean>
  >({});
  const [milestoneNotes, setMilestoneNotes] = useState<Record<string, string>>(
    {},
  );
  const [replacementVerified, setReplacementVerified] = useState(false);
  const [verificationUrl, setVerificationUrl] = useState("");

  function invalidateDraft() {
    setReviewed(false);
    setPreview((current) => (current?.state === "unknown" ? current : null));
    setConfirmReady(false);
    session.setWriteFinalizeUrl(undefined);
    session.setNotice("");
  }

  function clearDraft() {
    setCoverLetter("");
    setBid("");
    setFixedTerms(EMPTY_FIXED_PRICE_TERMS);
    setReviewed(false);
    setSaveReviewed(false);
    setConfirmReady(false);
    setPreview(null);
    setReplacementVerified(false);
    setVerificationUrl("");
    session.setWriteFinalizeUrl(undefined);
  }

  // A confirm write that ended "unknown" keeps the preview shell so the user
  // can verify on Upwork and create a replacement preview.
  function handleConfirmationError(error: unknown, milestoneId?: string) {
    setConfirmReady(false);
    if (!(error instanceof ApiError) || error.previewState === "unknown") {
      const url = error instanceof ApiError ? error.verificationUrl : undefined;
      setVerificationUrl(upworkFinalizeUrl(url) ?? "https://www.upwork.com/");
      session.setError("");
      setReviewed(false);
      setReplacementVerified(false);
      setPreview((current) => ({
        data: current?.data ?? null,
        state: "unknown",
        milestoneId: milestoneId ?? current?.milestoneId,
      }));
    }
  }

  async function draftLetter() {
    const generation = session.accountGeneration.current;
    const id = search.selectedJob ? jobId(search.selectedJob) : "";
    session.setBusy(true);
    session.setError("");
    session.setNotice("");
    try {
      const result = await session.api<{ coverLetter: string; provider: string }>(
        "/api/proposals/draft",
        {
          method: "POST",
          body: JSON.stringify({ jobId: id }),
        },
      );
      if (generation !== session.accountGeneration.current) return;
      invalidateDraft();
      setCoverLetter(result.coverLetter);
      session.setNotice(
        `Draft ready from ${result.provider === "openai" ? "OpenAI" : "Claude"}. Edit it before preview.`,
      );
    } catch (err) {
      if (generation === session.accountGeneration.current)
        session.setError(err instanceof Error ? err.message : "Draft failed");
    } finally {
      if (generation === session.accountGeneration.current)
        session.setBusy(false);
    }
  }

  async function createPreview() {
    const id = search.selectedJob ? jobId(search.selectedJob) : "";
    if (!id || !reviewed) {
      session.setError("Review a complete proposal before creating a preview.");
      return;
    }
    const job = isRecord(search.jobDetail) ? search.jobDetail : search.selectedJob;
    const terms =
      job && jobIsFixedPrice(job) ? fixedTermsFromDraft(fixedTerms) : {};
    const result = await session.runAction(
      () =>
        session.api<{
          data: unknown;
          preview: { previewId?: string; type?: string };
        }>("/api/proposals", {
          method: "POST",
          body: JSON.stringify({
            intent: "preview",
            accountId: session.status?.selectedAccount?.orgUid,
            jobId: id,
            coverLetter,
            chargedAmount: Number(bid),
            ...terms,
            confirmed: reviewed,
            replacementVerified,
          }),
        }),
      "Proposal preview created.",
      handleConfirmationError,
    );
    if (!result) return;
    setConfirmReady(false);
    setReplacementVerified(false);
    setVerificationUrl("");
    setReviewed(false);
    setPreview({
      previewId: result.preview.previewId,
      type: result.preview.type,
      data: result.data,
      state: "pending",
    });
  }

  async function submitPreview() {
    if (!preview?.previewId || !preview.type || preview.state !== "pending") {
      session.setError("Create a preview before submitting.");
      return;
    }
    if (!confirmReady) {
      session.setError("Confirm that you reviewed the preview before submitting.");
      return;
    }
    const isJobView =
      session.view === "jobs" || session.view === "saved";
    const submitted = await session.runAction(
      () =>
        session.api("/api/proposals", {
          method: "POST",
          body: JSON.stringify({
            intent: "confirm",
            accountId: session.status?.selectedAccount?.orgUid,
            previewId: preview.previewId,
            type: preview.type,
            confirmed: confirmReady,
          }),
        }),
      isJobView ? "Proposal submitted." : "Confirmed.",
      handleConfirmationError,
    );
    if (submitted === undefined) return;
    setConfirmReady(false);
    setPreview({
      data: submitted,
      previewId: preview.previewId,
      type: preview.type,
      state: "confirmed",
    });
    const milestoneId = preview.milestoneId;
    if (milestoneId)
      setMilestoneNotes((notes) => ({ ...notes, [milestoneId]: "" }));
    void work.refreshWorkList(isJobView ? "proposals" : session.view);
    if (session.view === "contracts" && work.selectedItem)
      void work.refreshMilestones(itemId(work.selectedItem));
  }

  async function saveSelectedJob() {
    const id = search.selectedJob ? jobId(search.selectedJob) : "";
    if (!id) {
      session.setError("This job has no id to save.");
      return;
    }
    if (!saveReviewed) {
      session.setError("Confirm that you reviewed this job before saving it.");
      return;
    }
    const result = await session.runAction(
      () =>
        session.api("/api/jobs", {
          method: "POST",
          body: JSON.stringify({
            accountId: session.status?.selectedAccount?.orgUid,
            jobId: id,
            confirmed: saveReviewed,
          }),
        }),
      "Job saved to your Upwork saved jobs.",
    );
    if (result !== undefined) setSaveReviewed(false);
  }

  async function sendMessage() {
    if (!work.roomId.trim()) {
      session.setError("A message room is required.");
      return;
    }
    if (!messageText.trim()) {
      session.setError("Write a message before sending.");
      return;
    }
    if (!messageReviewed) {
      session.setError("Confirm that you reviewed this message before sending it.");
      return;
    }
    const result = await session.runAction(
      () =>
        session.api("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "message",
            accountId: session.status?.selectedAccount?.orgUid,
            roomId: work.roomId.trim(),
            text: messageText,
            confirmed: messageReviewed,
          }),
        }),
      "Message sent.",
    );
    if (result === undefined) return;
    setMessageText("");
    setMessageReviewed(false);
    if (work.roomId.trim()) void work.loadRoomMessages(work.roomId.trim());
  }

  async function respondInvitation(
    action: "accept_invitation" | "decline_invitation",
  ) {
    if (!work.selectedItem) return;
    const id = itemId(work.selectedItem);
    if (!id) {
      session.setError("This invitation has no id.");
      return;
    }
    if (!reviewed) {
      session.setError("Confirm that you reviewed this invitation response.");
      return;
    }
    const result = await session.runAction(
      () =>
        session.api<{
          data?: unknown;
          preview?: { previewId?: string; type?: string };
        }>("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "invitation",
            accountId: session.status?.selectedAccount?.orgUid,
            replacementVerified,
            invitationId: id,
            action,
            ...(action === "accept_invitation"
              ? {
                  coverLetter,
                  chargedAmount: bid.trim() ? Number(bid) : undefined,
                }
              : {}),
            confirmed: reviewed,
          }),
        }),
      undefined,
      handleConfirmationError,
    );
    if (!result) return;
    setReplacementVerified(false);
    setReviewed(false);
    setConfirmReady(false);
    setPreview({
      previewId: result.preview?.previewId,
      type: result.preview?.type,
      data: result.data ?? result,
      state: "pending",
    });
    void work.refreshWorkList("invitations");
  }

  async function respondOffer(action: string) {
    if (!work.selectedItem) return;
    const id = itemId(work.selectedItem);
    if (!id) {
      session.setError("This offer has no id.");
      return;
    }
    if (!reviewed) {
      session.setError("Confirm that you reviewed this offer action.");
      return;
    }
    const result = await session.runAction(
      () =>
        session.api<{
          data?: unknown;
          preview?: { previewId?: string; type?: string };
        }>("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "offer",
            accountId: session.status?.selectedAccount?.orgUid,
            replacementVerified,
            offerId: id,
            action,
            confirmed: reviewed,
          }),
        }),
      undefined,
      handleConfirmationError,
    );
    if (!result) return;
    setReplacementVerified(false);
    setReviewed(false);
    setConfirmReady(false);
    setPreview({
      previewId: result.preview?.previewId,
      type: result.preview?.type,
      data: result.data ?? result,
      state: "pending",
    });
    void work.refreshWorkList("offers");
  }

  async function submitMilestoneFor(milestone: Record<string, unknown>) {
    const id = itemId(milestone);
    if (!id) {
      session.setError("This milestone has no id.");
      return;
    }
    if (!milestoneReviewed[id]) {
      session.setError("Confirm that you reviewed this milestone submission.");
      return;
    }
    const note = milestoneNotes[id] ?? "";
    const result = await session.runAction(
      () =>
        session.api<{
          data?: unknown;
          preview?: { previewId?: string; type?: string };
        }>("/api/work", {
          method: "POST",
          body: JSON.stringify({
            intent: "milestone",
            accountId: session.status?.selectedAccount?.orgUid,
            replacementVerified:
              preview?.milestoneId === id && replacementVerified,
            milestoneId: id,
            note,
            confirmed: milestoneReviewed[id],
          }),
        }),
      undefined,
      (err) => handleConfirmationError(err, id),
    );
    if (!result) return;
    setReplacementVerified(false);
    setMilestoneReviewed((approvals) => ({ ...approvals, [id]: false }));
    setConfirmReady(false);
    setPreview({
      previewId: result.preview?.previewId,
      type: result.preview?.type,
      data: result.data ?? result,
      state: "pending",
      milestoneId: id,
    });

    void work.refreshMilestones(work.selectedItem ? itemId(work.selectedItem) : "");
  }

  function changeCoverLetter(value: string) {
    setCoverLetter(value);
    invalidateDraft();
  }

  function changeBid(value: string) {
    setBid(value);
    invalidateDraft();
  }

  function changeFixedTerms(value: FixedPriceTermsDraft) {
    setFixedTerms(value);
    invalidateDraft();
  }

  function changeMessageText(value: string) {
    setMessageText(value);
    setMessageReviewed(false);
  }

  // Editing a milestone note revokes only that milestone's approval.
  function changeMilestoneNote(id: string, value: string) {
    if (preview?.milestoneId === id) invalidateDraft();
    setMilestoneNotes((notes) => ({ ...notes, [id]: value }));
    setMilestoneReviewed((approvals) => ({ ...approvals, [id]: false }));
  }

  function changeMilestoneReviewed(id: string, checked: boolean) {
    setMilestoneReviewed((approvals) => ({ ...approvals, [id]: checked }));
  }

  // A write that ended "unknown" revokes the message and save approvals.
  function resetWriteApprovals() {
    setMessageReviewed(false);
    setSaveReviewed(false);
  }

  // Room/message context switches revoke message and milestone approvals.
  function resetMessageDrafts() {
    setMessageReviewed(false);
    setMilestoneReviewed({});
    setMilestoneNotes({});
  }

  // Account-bound reset: drop every draft, approval, and preview.
  function reset() {
    clearDraft();
    setMessageText("");
    setMessageReviewed(false);
    setMilestoneReviewed({});
    setMilestoneNotes({});
  }

  return {
    coverLetter,
    setCoverLetter,
    bid,
    setBid,
    fixedTerms,
    changeFixedTerms,
    reviewed,
    setReviewed,
    saveReviewed,
    setSaveReviewed,
    preview,
    setPreview,
    confirmReady,
    setConfirmReady,
    messageText,
    setMessageText,
    messageReviewed,
    setMessageReviewed,
    milestoneReviewed,
    setMilestoneReviewed,
    milestoneNotes,
    setMilestoneNotes,
    replacementVerified,
    setReplacementVerified,
    verificationUrl,
    setVerificationUrl,
    invalidateDraft,
    clearDraft,
    handleConfirmationError,
    draftLetter,
    createPreview,
    submitPreview,
    saveSelectedJob,
    sendMessage,
    respondInvitation,
    respondOffer,
    submitMilestoneFor,
    changeCoverLetter,
    changeBid,
    changeMessageText,
    changeMilestoneNote,
    changeMilestoneReviewed,
    resetWriteApprovals,
    resetMessageDrafts,
    reset,
  };
}

export type Confirmations = ReturnType<typeof useConfirmations>;
