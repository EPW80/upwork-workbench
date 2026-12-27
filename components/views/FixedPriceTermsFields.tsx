import {
  DURATION_LABELS,
  FIXED_PRICE_DURATIONS,
  MILESTONE_DESCRIPTION_MAX,
  fixedPriceTermsProblem,
  type FixedPriceDuration,
  type FixedPriceTerms,
  type PaymentMode,
} from "@/lib/proposal-terms";

export type MilestoneDraft = { description: string; amount: string; dueDate: string };

export type FixedPriceTermsDraft = {
  estimatedDuration: FixedPriceDuration | "";
  paymentMode: PaymentMode | "";
  milestones: MilestoneDraft[];
};

export const EMPTY_FIXED_PRICE_TERMS: FixedPriceTermsDraft = {
  estimatedDuration: "",
  paymentMode: "",
  milestones: [],
};

const EMPTY_MILESTONE: MilestoneDraft = { description: "", amount: "", dueDate: "" };

export function fixedTermsFromDraft(draft: FixedPriceTermsDraft): FixedPriceTerms {
  return {
    estimatedDuration: draft.estimatedDuration || undefined,
    paymentMode: draft.paymentMode || undefined,
    milestones:
      draft.paymentMode === "by_milestone"
        ? draft.milestones.map((m) => ({
            description: m.description,
            amount: Number(m.amount),
            dueDate: m.dueDate || undefined,
          }))
        : undefined,
  };
}

/** What blocks a fixed-price preview, or undefined when the terms are complete. */
export function fixedTermsProblem(draft: FixedPriceTermsDraft, bid: string) {
  return fixedPriceTermsProblem(fixedTermsFromDraft(draft), Number(bid), {
    requireDuration: true,
  });
}

type Props = {
  terms: FixedPriceTermsDraft;
  problem?: string;
  busy: boolean;
  onChange: (terms: FixedPriceTermsDraft) => void;
};

export function FixedPriceTermsFields({ terms, problem, busy, onChange }: Props) {
  const setMilestone = (index: number, patch: Partial<MilestoneDraft>) =>
    onChange({
      ...terms,
      milestones: terms.milestones.map((m, i) => (i === index ? { ...m, ...patch } : m)),
    });

  return (
    <div className="stack">
      <label className="field">
        Estimated duration
        <select
          value={terms.estimatedDuration}
          disabled={busy}
          onChange={(event) =>
            onChange({
              ...terms,
              estimatedDuration: event.target.value as FixedPriceDuration | "",
            })
          }
        >
          <option value="">Choose how long it will take</option>
          {FIXED_PRICE_DURATIONS.map((duration) => (
            <option key={duration} value={duration}>
              {DURATION_LABELS[duration]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Payment
        <select
          value={terms.paymentMode}
          disabled={busy}
          onChange={(event) => {
            const paymentMode = event.target.value as PaymentMode | "";
            onChange({
              ...terms,
              paymentMode,
              milestones:
                paymentMode === "by_milestone" && terms.milestones.length === 0
                  ? [{ ...EMPTY_MILESTONE }]
                  : terms.milestones,
            });
          }}
        >
          <option value="">Choose how you want to be paid</option>
          <option value="by_project">By project: the whole amount on delivery</option>
          <option value="by_milestone">By milestone</option>
        </select>
      </label>
      {terms.paymentMode === "by_milestone" && (
        <div className="stack">
          {terms.milestones.map((milestone, index) => (
            <div className="row" key={index}>
              <label className="field">
                Milestone {index + 1}
                <input
                  value={milestone.description}
                  disabled={busy}
                  maxLength={MILESTONE_DESCRIPTION_MAX}
                  placeholder="What is delivered"
                  onChange={(event) =>
                    setMilestone(index, { description: event.target.value })
                  }
                />
              </label>
              <label className="field">
                Amount
                <input
                  value={milestone.amount}
                  disabled={busy}
                  inputMode="decimal"
                  onChange={(event) => setMilestone(index, { amount: event.target.value })}
                />
              </label>
              <label className="field">
                Due date (optional)
                <input
                  type="date"
                  value={milestone.dueDate}
                  disabled={busy}
                  onChange={(event) => setMilestone(index, { dueDate: event.target.value })}
                />
              </label>
              <button
                className="ghost"
                disabled={busy || terms.milestones.length === 1}
                onClick={() =>
                  onChange({
                    ...terms,
                    milestones: terms.milestones.filter((_, i) => i !== index),
                  })
                }
              >
                Remove
              </button>
            </div>
          ))}
          <div className="row">
            <button
              className="ghost"
              disabled={busy}
              onClick={() =>
                onChange({
                  ...terms,
                  milestones: [...terms.milestones, { ...EMPTY_MILESTONE }],
                })
              }
            >
              Add milestone
            </button>
          </div>
        </div>
      )}
      {problem ? <p className="help">{problem}</p> : null}
    </div>
  );
}
