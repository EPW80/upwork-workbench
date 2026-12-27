// Fixed-price proposal terms. Upwork's manage_proposals create refuses to build
// a preview for a fixed-price job without them: it answers
// status "terms_required" instead. Pure module: the server and the browser
// both import it.

export const FIXED_PRICE_DURATIONS = [
  "less_than_1_month",
  "1_to_3_months",
  "3_to_6_months",
  "more_than_6_months",
] as const;
export type FixedPriceDuration = (typeof FIXED_PRICE_DURATIONS)[number];

export const DURATION_LABELS: Record<FixedPriceDuration, string> = {
  less_than_1_month: "Less than 1 month",
  "1_to_3_months": "1 to 3 months",
  "3_to_6_months": "3 to 6 months",
  more_than_6_months: "More than 6 months",
};

export const PAYMENT_MODES = ["by_project", "by_milestone"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export type FixedPriceMilestone = {
  description: string;
  amount: number;
  /** YYYY-MM-DD */
  dueDate?: string;
};

export type FixedPriceTerms = {
  estimatedDuration?: FixedPriceDuration;
  paymentMode?: PaymentMode;
  milestones?: FixedPriceMilestone[];
};

// Limits from Upwork's manage_proposals create schema.
export const MILESTONE_MIN_AMOUNT = 5;
export const MILESTONE_MAX_AMOUNT = 50_000;
export const MILESTONE_DESCRIPTION_MAX = 200;

const cents = (amount: number) => Math.round(amount * 100);

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/**
 * Returns what is wrong with these terms, or undefined when they can be sent.
 * requireDuration is for callers that know the job is fixed-price.
 */
export function fixedPriceTermsProblem(
  terms: FixedPriceTerms,
  chargedAmount: number,
  options: { requireDuration?: boolean } = {},
): string | undefined {
  const { estimatedDuration, paymentMode, milestones } = terms;
  if (options.requireDuration && !estimatedDuration) {
    return "Choose how long the project will take.";
  }
  if (options.requireDuration && !paymentMode) {
    return "Choose how you want to be paid: by project or by milestone.";
  }
  if (milestones && milestones.length > 0 && paymentMode !== "by_milestone") {
    return "Milestones can only be sent when paying by milestone.";
  }
  if (paymentMode !== "by_milestone") return undefined;
  if (!milestones || milestones.length === 0) {
    return "Add at least one milestone, or choose to be paid by project.";
  }
  for (const [index, milestone] of milestones.entries()) {
    const label = `Milestone ${index + 1}`;
    const description = milestone.description.trim();
    if (!description) return `${label} needs a description.`;
    if (description.length > MILESTONE_DESCRIPTION_MAX) {
      return `${label}'s description is over ${MILESTONE_DESCRIPTION_MAX} characters.`;
    }
    if (
      !Number.isFinite(milestone.amount) ||
      milestone.amount < MILESTONE_MIN_AMOUNT ||
      milestone.amount > MILESTONE_MAX_AMOUNT
    ) {
      return `${label} must be between $${MILESTONE_MIN_AMOUNT} and $${MILESTONE_MAX_AMOUNT.toLocaleString("en-US")}.`;
    }
    if (milestone.dueDate && !isCalendarDate(milestone.dueDate)) {
      return `${label}'s due date must be a real date (YYYY-MM-DD).`;
    }
  }
  const total = milestones.reduce((sum, m) => sum + cents(m.amount), 0);
  if (total !== cents(chargedAmount)) {
    return `Milestones add up to $${(total / 100).toFixed(2)}, but the fixed price is $${chargedAmount.toFixed(2)}. They must match.`;
  }
  return undefined;
}

/** The create params Upwork expects, under its own names. */
export function fixedPriceTermsParams(
  terms: FixedPriceTerms,
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  if (terms.estimatedDuration) {
    params.estimated_duration = terms.estimatedDuration;
  }
  if (terms.paymentMode) params.payment_mode = terms.paymentMode;
  if (terms.paymentMode === "by_milestone" && terms.milestones?.length) {
    params.milestones = terms.milestones.map((m) => ({
      description: m.description.trim(),
      amount: m.amount,
      ...(m.dueDate ? { due_date: m.dueDate } : {}),
    }));
  }
  return params;
}
