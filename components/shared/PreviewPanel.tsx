import { useState } from "react";
import { isRecord, pickNumber, pickString } from "@/lib/json";
import { extractPreview } from "@/lib/mcp/parse";
import { UNCERTAIN_SUBMISSION_MESSAGE } from "@/lib/security/confirm-gate";
import { RawDataDetails } from "@/components/shared/RawDataDetails";
import { askUserParts } from "@/lib/ask-user";
import type { PreviewState } from "@/components/hooks/useConfirmations";

type PreviewPanelProps = {
  preview: PreviewState;
  isJobView: boolean;
  busy: boolean;
  confirmReady: boolean;
  onConfirmReadyChange: (checked: boolean) => void;
  replacementVerified: boolean;
  onReplacementVerifiedChange: (checked: boolean) => void;
  verificationUrl: string;
  onSubmitPreview: () => void;
};

export function PreviewPanel({
  preview,
  isJobView,
  busy,
  confirmReady,
  onConfirmReadyChange,
  replacementVerified,
  onReplacementVerifiedChange,
  verificationUrl,
  onSubmitPreview,
}: PreviewPanelProps) {
  const data = isRecord(preview.data) ? preview.data : undefined;
  const summary = isRecord(data?.summary) ? data.summary : data;
  const target = pickString(summary, ["job", "job_id", "job_reference", "title", "contract_id"]);
  const action = pickString(summary, ["action", "type"]) ?? preview.type;
  const cost = pickNumber(summary, ["connects", "connects_cost"]);
  const charged =
    pickNumber(summary, ["charged_amount", "bid"]) ??
    pickString(summary, ["charged_amount", "bid"]);
  const finalize =
    preview.state !== "unknown" && extractPreview(preview.data).finalizeUrl;
  // Upwork attaches a question the freelancer must answer before submitting,
  // e.g. the Dispute Assistance terms on fixed-price proposals.
  const askUser = pickString(isRecord(data?.preview) ? data.preview : undefined, [
    "ask_user",
  ]);
  const [acknowledgedFor, setAcknowledgedFor] = useState<string>();
  const acknowledged = !askUser || acknowledgedFor === preview.previewId;

  return (
    <div className="stack">
      <h3>
        {preview.state === "unknown"
          ? "Submission needs verification"
          : preview.state === "confirmed"
            ? isJobView
              ? "Submitted"
              : "Confirmed"
            : "Preview"}
      </h3>
      {preview.type ? (
        <p className="help">
          <strong>Target:</strong> {preview.type}
          {preview.previewId ? ` (${preview.previewId})` : ""}
        </p>
      ) : (
        <p className="help">
          <strong>Target:</strong> {preview.previewId ?? "unknown"}
        </p>
      )}
      {target && <p className="help">For {target}</p>}
      {action && <p className="help">Action: {action}</p>}
      {cost !== undefined && <p className="help">Connects: {cost}</p>}
      {charged !== undefined ? (
        <p className="help">
          <strong>Bid:</strong> {charged}
        </p>
      ) : null}
      <p className="help">
        <strong>Status:</strong> {preview.state}
      </p>
      {preview.data != null ? <RawDataDetails payload={preview.data} /> : null}
      {finalize && (
        <a href={finalize} target="_blank" rel="noreferrer">
          Finish this action on upwork.com
        </a>
      )}
      {preview.state === "unknown" ? (
        <div className="notice" role="alert">
          <p>{UNCERTAIN_SUBMISSION_MESSAGE}</p>
          {verificationUrl ? (
            <a href={verificationUrl} target="_blank" rel="noreferrer">
              Verify this action on Upwork
            </a>
          ) : null}
          <label className="check">
            <input
              type="checkbox"
              checked={replacementVerified}
              disabled={busy}
              onChange={(event) =>
                onReplacementVerifiedChange(event.target.checked)
              }
            />
            I checked Upwork and need to create a replacement preview.
          </label>
        </div>
      ) : null}
      {preview.state === "pending" && preview.previewId && preview.type && (
        <>
          {askUser ? (
            <div className="notice" role="note">
              {askUserParts(askUser).paragraphs.map((paragraph, index) => (
                <p key={index}>{paragraph}</p>
              ))}
              <label className="check">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  disabled={busy}
                  onChange={(event) =>
                    setAcknowledgedFor(
                      event.target.checked ? preview.previewId : undefined,
                    )
                  }
                />
                {askUserParts(askUser).question}
              </label>
            </div>
          ) : null}
          <label className="check">
            <input
              type="checkbox"
              checked={confirmReady}
              disabled={busy}
              onChange={(event) => onConfirmReadyChange(event.target.checked)}
            />
            {isJobView
              ? "I reviewed the preview, Connects cost, and bid. Submit this proposal."
              : "I reviewed the preview and want to confirm it."}
          </label>
          <button
            className="danger"
            disabled={busy || !confirmReady || !acknowledged}
            onClick={onSubmitPreview}
          >
            {isJobView ? "Confirm submit" : "Confirm preview"}
          </button>
        </>
      )}
    </div>
  );
}
