import { useMemo } from "react";
import { pickNumber, pickString } from "@/lib/json";
import { displayValue, record, itemStatus, itemId, itemRows, itemTitle } from "@/components/shared/records";
import { RawDataDetails } from "@/components/shared/RawDataDetails";
import type { ReactNode } from "react";

type WorkView = "proposals" | "invitations" | "offers" | "contracts";

type WorkListViewProps = {
  view: WorkView;
  busy: boolean;
  workItems: unknown;
  selectedItem: Record<string, unknown> | null;
  milestones: unknown;
  milestoneReviewed: Record<string, boolean>;
  milestoneNotes: Record<string, string>;
  reviewed: boolean;
  coverLetter: string;
  bid: string;
  needsVerification: boolean;
  previewPanel: ReactNode;
  onCoverLetterChange: (value: string) => void;
  onBidChange: (value: string) => void;
  onReviewedChange: (checked: boolean) => void;
  onRespondInvitation: (action: "accept_invitation" | "decline_invitation") => void;
  onRespondOffer: (action: string) => void;
  onMilestoneNoteChange: (id: string, value: string) => void;
  onMilestoneReviewedChange: (id: string, checked: boolean) => void;
  onMilestoneSubmit: (milestone: Record<string, unknown>) => void;
};

// Field priorities per list type; first match wins, missing fields are hidden.
function workItemFields(
  view: WorkView,
  item: Record<string, unknown>,
): Array<[string, string | number | undefined]> {
  switch (view) {
    case "proposals":
      return [
        ["Job title", itemTitle(item)],
        ["Bid", pickNumber(item, ["charged_amount", "amount", "bid"]) ?? displayValue(record(item.terms).chargeRate)],
        ["Status", itemStatus(item)],
        [
          "Submitted",
          pickString(item, ["created_at", "submitted_at", "date"]) ?? displayValue(record(item.auditDetails).createdDateTime),
        ],
      ];
    case "invitations":
      return [
        ["Job title", itemTitle(item)],
        ["Client", pickString(item, ["client_name", "client"]) ?? displayValue(item.client)],
        [
          "Invited",
          pickString(item, ["created_at", "invited_at", "date"]),
        ],
        ["Status", itemStatus(item)],
      ];
    case "offers":
      return [
        ["Client", pickString(item, ["client_name", "client"]) ?? displayValue(item.client)],
        [
          "Contract",
          pickString(item, ["title", "job_title", "contract_title"]),
        ],
        [
          "Compensation",
          pickNumber(item, ["amount", "charged_amount", "rate"]) ??
            pickString(item, ["amount", "charged_amount", "rate"]),
        ],
        ["Status", itemStatus(item)],
      ];
    case "contracts":
      return [
        ["Client", pickString(item, ["client_name", "client"]) ?? displayValue(item.client)],
        ["Title", itemTitle(item)],
        [
          "Rate",
          pickNumber(item, ["rate", "hourly_rate", "amount"]) ??
            pickString(item, ["rate", "hourly_rate", "amount"]),
        ],
        ["Start", pickString(item, ["start_date"])],
        ["End", pickString(item, ["end_date"])],
        ["Status", itemStatus(item)],
      ];
  }
}

function WorkItemCard({
  view,
  item,
}: {
  view: WorkView;
  item: Record<string, unknown>;
}) {
  const fields = workItemFields(view, item).filter(
    (entry): entry is [string, string | number] => entry[1] !== undefined,
  );
  return (
    <div className="stack">
      <strong>{itemTitle(item)}</strong>
      {fields.length > 0 ? (
        <p className="help">
          {fields.map(([label, value]) => `${label}: ${value}`).join(" · ")}
        </p>
      ) : null}
      <RawDataDetails payload={item} />
    </div>
  );
}

export function WorkListView({
  view,
  busy,
  workItems,
  selectedItem,
  milestones,
  milestoneReviewed,
  milestoneNotes,
  reviewed,
  coverLetter,
  bid,
  needsVerification,
  previewPanel,
  onCoverLetterChange,
  onBidChange,
  onReviewedChange,
  onRespondInvitation,
  onRespondOffer,
  onMilestoneNoteChange,
  onMilestoneReviewedChange,
  onMilestoneSubmit,
}: WorkListViewProps) {
  const workRows = useMemo(() => itemRows(workItems), [workItems]);
  const milestoneRows = useMemo(() => itemRows(milestones), [milestones]);

  return (
    <>
      <h2>{selectedItem ? itemTitle(selectedItem) : view}</h2>
      <p className="help">
        Binding offer acceptance finishes on upwork.com if a finalize link is
        returned. Every write still needs your confirmation.
      </p>
      {workItems != null && <RawDataDetails payload={workItems} summary="Raw list data" />}
      {selectedItem ? (
        <>
          <WorkItemCard view={view} item={selectedItem} />
          {view === "invitations" ? (
            <>
              <label className="field">
                Cover letter for invitation
                <textarea
                  value={coverLetter}
                  disabled={busy}
                  onChange={(event) => onCoverLetterChange(event.target.value)}
                />
              </label>
              <label className="field">
                Bid amount
                <input
                  value={bid}
                  disabled={busy}
                  onChange={(event) => onBidChange(event.target.value)}
                />
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  disabled={busy}
                  onChange={(event) => onReviewedChange(event.target.checked)}
                />
                I reviewed this invitation response.
              </label>
              <div className="row">
                <button
                  className="solid"
                  disabled={busy || !reviewed || needsVerification}
                  onClick={() => onRespondInvitation("accept_invitation")}
                >
                  Preview accept
                </button>
                <button
                  className="ghost"
                  disabled={busy || !reviewed || needsVerification}
                  onClick={() => onRespondInvitation("decline_invitation")}
                >
                  Preview decline
                </button>
              </div>
            </>
          ) : null}
          {view === "offers" ? (
            <>
              <label className="check">
                <input
                  type="checkbox"
                  checked={reviewed}
                  disabled={busy}
                  onChange={(event) => onReviewedChange(event.target.checked)}
                />
                I reviewed this offer action.
              </label>
              <div className="row">
                {["accept", "decline", "request_changes"].map((action) => (
                  <button
                    key={action}
                    className={action === "accept" ? "solid" : "ghost"}
                    disabled={busy || !reviewed || needsVerification}
                    onClick={() => onRespondOffer(action)}
                  >
                    {action.replace("_", " ")}
                  </button>
                ))}
              </div>
            </>
          ) : null}
          {view === "contracts" ? (
            <>
              <h3>Milestones</h3>
              {milestoneRows.length === 0 ? (
                <p className="help">No milestones yet.</p>
              ) : null}
              <RawDataDetails payload={milestones} />
              {milestoneRows.map((milestone) => {
                const id = itemId(milestone);
                const amount = pickNumber(milestone, [
                  "amount",
                  "charged_amount",
                ]) ?? displayValue(milestone.fundedAmount) ?? displayValue(milestone.depositAmount);
                const due = pickString(milestone, ["due_date", "deadline"]) ?? displayValue(milestone.dueDateTime);
                const status = itemStatus(milestone);
                return (
                  <div
                    key={id || itemTitle(milestone)}
                    className="stack"
                  >
                    <strong>{itemTitle(milestone)}</strong>
                    {amount !== undefined || due || status ? (
                      <p className="help">
                        {[
                          amount !== undefined ? `Amount: ${amount}` : null,
                          due ? `Due: ${due}` : null,
                          status ? `Status: ${status}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    ) : null}
                    <label className="field">
                      Submission note
                      <textarea
                        value={id ? (milestoneNotes[id] ?? "") : ""}
                        onChange={(event) => {
                          if (!id) return;
                          onMilestoneNoteChange(id, event.target.value);
                        }}
                        disabled={busy}
                      />
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={Boolean(id && milestoneReviewed[id])}
                        disabled={busy}
                        onChange={(event) => {
                          if (!id) return;
                          onMilestoneReviewedChange(id, event.target.checked);
                        }}
                      />
                      I reviewed this milestone submission.
                    </label>
                    <button
                      className="solid"
                      disabled={
                        busy ||
                        !milestoneReviewed[id] ||
                        needsVerification
                      }
                      onClick={() => onMilestoneSubmit(milestone)}
                    >
                      Preview milestone submit
                    </button>
                  </div>
                );
              })}
            </>
          ) : null}
          {previewPanel}
        </>
      ) : (
        <>
          {workRows.length === 0 ? (
            <p className="help">No {view} yet.</p>
          ) : (
            workRows.map((item) => (
              <WorkItemCard key={itemId(item) || itemTitle(item)} view={view} item={item} />
            ))
          )}
        </>
      )}
    </>
  );
}
