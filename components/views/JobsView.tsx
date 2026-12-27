import { isRecord, pickNumber, pickString } from "@/lib/json";
import { jobId, jobIsFixedPrice, jobTitle } from "@/lib/ui-jobs";
import { RawDataDetails } from "@/components/shared/RawDataDetails";
import {
  FixedPriceTermsFields,
  fixedTermsProblem,
  type FixedPriceTermsDraft,
} from "@/components/views/FixedPriceTermsFields";
import type { ReactNode } from "react";

type JobsViewProps = {
  detail: Record<string, unknown> | null;
  busy: boolean;
  drafting?: {
    anthropic: boolean;
    openai: boolean;
  };
  coverLetter: string;
  bid: string;
  fixedTerms: FixedPriceTermsDraft;
  reviewed: boolean;
  saveReviewed: boolean;
  needsVerification: boolean;
  previewPanel: ReactNode;
  onCoverLetterChange: (value: string) => void;
  onBidChange: (value: string) => void;
  onFixedTermsChange: (value: FixedPriceTermsDraft) => void;
  onReviewedChange: (checked: boolean) => void;
  onSaveReviewedChange: (checked: boolean) => void;
  onDraftLetter: () => void;
  onCreatePreview: () => void;
  onSaveJob: () => void;
};

export function JobsView({
  detail,
  busy,
  drafting,
  coverLetter,
  bid,
  fixedTerms,
  reviewed,
  saveReviewed,
  needsVerification,
  previewPanel,
  onCoverLetterChange,
  onBidChange,
  onFixedTermsChange,
  onReviewedChange,
  onSaveReviewedChange,
  onDraftLetter,
  onCreatePreview,
  onSaveJob,
}: JobsViewProps) {
  const client = detail && isRecord(detail.client) ? detail.client : undefined;
  const canDraft = Boolean(drafting?.anthropic || drafting?.openai);
  const fixedPrice = detail ? jobIsFixedPrice(detail) === true : false;
  const termsProblem =
    fixedPrice && bid.trim() ? fixedTermsProblem(fixedTerms, bid) : undefined;

  return (
    <>
      <h2>{detail ? jobTitle(detail) : "Select a job"}</h2>
      {detail ? (
        <>
          <p className="help">
            {pickString(detail, ["description", "snippet"]) ??
              "Job details load from Upwork MCP."}
          </p>
          <div className="row">
            <span className="chip" style={{ color: "var(--ink)" }}>
              Connects cost{" "}
              {pickNumber(detail, ["connects_cost", "connects"]) ?? "—"}
            </span>
            <span className="chip" style={{ color: "var(--ink)" }}>
              Client rating{" "}
              {pickNumber(client, ["rating"]) ??
                pickString(detail, ["client_rating_basis"]) ??
                "—"}
            </span>
          </div>
          <label className="field">
            Cover letter
            <textarea
              value={coverLetter}
              disabled={busy}
              onChange={(event) => onCoverLetterChange(event.target.value)}
              placeholder="Write from the job and your real profile. Do not invent results."
            />
          </label>
          <label className="field">
            {fixedPrice ? "Fixed price (total)" : "Bid amount"}
            <input
              value={bid}
              disabled={busy}
              onChange={(event) => onBidChange(event.target.value)}
              inputMode="decimal"
            />
          </label>
          {fixedPrice && (
            <FixedPriceTermsFields
              terms={fixedTerms}
              problem={termsProblem}
              busy={busy}
              onChange={onFixedTermsChange}
            />
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={reviewed}
              disabled={busy}
              onChange={(event) => onReviewedChange(event.target.checked)}
            />
            I reviewed this draft and want Upwork to create a preview.
          </label>
          <div className="row">
            <button
              className="ghost"
              disabled={busy || !canDraft}
              onClick={onDraftLetter}
            >
              {canDraft ? "Draft cover letter" : "Add a model key to draft"}
            </button>
            <button
              className="solid"
              disabled={
                busy ||
                !reviewed ||
                !bid.trim() ||
                !coverLetter.trim() ||
                Boolean(termsProblem) ||
                needsVerification
              }
              onClick={onCreatePreview}
            >
              Create proposal preview
            </button>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={saveReviewed}
              disabled={busy}
              onChange={(event) => onSaveReviewedChange(event.target.checked)}
            />
            I reviewed this job and want to save it to Upwork.
          </label>
          <div className="row">
            <button
              className="ghost"
              disabled={busy || !saveReviewed || !jobId(detail)}
              onClick={onSaveJob}
            >
              Save job
            </button>
          </div>
          {previewPanel}
          <RawDataDetails payload={detail} />
        </>
      ) : (
        <p className="help">
          Matched jobs appear in the queue. Open one to inspect Connects,
          client history, and draft a proposal.
        </p>
      )}
    </>
  );
}
