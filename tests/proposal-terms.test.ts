import { describe, expect, it } from "vitest";
import {
  fixedPriceTermsParams,
  fixedPriceTermsProblem,
} from "../lib/proposal-terms";
import { proposalSchema } from "../lib/validation";
import { jobIsFixedPrice } from "../lib/ui-jobs";
import { askUserParts } from "../lib/ask-user";

describe("fixed-price terms", () => {
  it("accepts hourly proposals with no terms", () => {
    expect(fixedPriceTermsProblem({}, 60)).toBeUndefined();
  });

  it("requires a duration and payment mode once the job is known to be fixed-price", () => {
    expect(fixedPriceTermsProblem({}, 100, { requireDuration: true })).toMatch(
      "how long",
    );
    expect(
      fixedPriceTermsProblem({ estimatedDuration: "less_than_1_month" }, 100, {
        requireDuration: true,
      }),
    ).toMatch("how you want to be paid");
    expect(
      fixedPriceTermsProblem(
        { estimatedDuration: "less_than_1_month", paymentMode: "by_project" },
        100,
        { requireDuration: true },
      ),
    ).toBeUndefined();
  });

  it("checks milestones against Upwork's limits and the total", () => {
    const base = { estimatedDuration: "1_to_3_months", paymentMode: "by_milestone" } as const;
    expect(fixedPriceTermsProblem({ ...base, milestones: [] }, 100)).toMatch(
      "at least one milestone",
    );
    expect(
      fixedPriceTermsProblem(
        { ...base, milestones: [{ description: " ", amount: 100 }] },
        100,
      ),
    ).toMatch("needs a description");
    expect(
      fixedPriceTermsProblem(
        { ...base, milestones: [{ description: "x".repeat(201), amount: 100 }] },
        100,
      ),
    ).toMatch("over 200 characters");
    expect(
      fixedPriceTermsProblem(
        {
          ...base,
          milestones: [
            { description: "Audit", amount: 4 },
            { description: "Fixes", amount: 96 },
          ],
        },
        100,
      ),
    ).toMatch("between $5 and $50,000");
    expect(
      fixedPriceTermsProblem(
        { ...base, milestones: [{ description: "Audit", amount: 100, dueDate: "2027-02-30" }] },
        100,
      ),
    ).toMatch("real date");
    expect(
      fixedPriceTermsProblem(
        {
          ...base,
          milestones: [
            { description: "Audit", amount: 60 },
            { description: "Fixes", amount: 30 },
          ],
        },
        100,
      ),
    ).toMatch("add up to $90.00");
    // Cents, not floats: 33.33 + 33.33 + 33.34 is exactly 100.
    expect(
      fixedPriceTermsProblem(
        {
          ...base,
          milestones: [
            { description: "One", amount: 33.33 },
            { description: "Two", amount: 33.33 },
            { description: "Three", amount: 33.34, dueDate: "2027-01-31" },
          ],
        },
        100,
      ),
    ).toBeUndefined();
  });

  it("refuses milestones unless paying by milestone", () => {
    expect(
      fixedPriceTermsProblem(
        { paymentMode: "by_project", milestones: [{ description: "All", amount: 100 }] },
        100,
      ),
    ).toMatch("only be sent when paying by milestone");
  });

  it("maps terms to Upwork's parameter names", () => {
    expect(fixedPriceTermsParams({})).toEqual({});
    expect(
      fixedPriceTermsParams({
        estimatedDuration: "less_than_1_month",
        paymentMode: "by_milestone",
        milestones: [
          { description: " Audit ", amount: 60, dueDate: "2027-01-15" },
          { description: "Fixes", amount: 40 },
        ],
      }),
    ).toEqual({
      estimated_duration: "less_than_1_month",
      payment_mode: "by_milestone",
      milestones: [
        { description: "Audit", amount: 60, due_date: "2027-01-15" },
        { description: "Fixes", amount: 40 },
      ],
    });
  });

  it("validates the terms in the preview request body", () => {
    const body = {
      intent: "preview",
      accountId: "org_a",
      jobId: "job_1",
      coverLetter: "letter",
      chargedAmount: 100,
      confirmed: true,
    };
    expect(
      proposalSchema.safeParse({
        ...body,
        estimatedDuration: "less_than_1_month",
        paymentMode: "by_milestone",
        milestones: [{ description: "All", amount: 100, dueDate: "2027-01-15" }],
      }).success,
    ).toBe(true);
    expect(
      proposalSchema.safeParse({ ...body, estimatedDuration: "two_weeks" }).success,
    ).toBe(false);
    expect(proposalSchema.safeParse({ ...body, paymentMode: "hourly" }).success).toBe(
      false,
    );
  });
});

describe("jobIsFixedPrice", () => {
  it("reads the contract type from a job detail", () => {
    const detail = (contractTerms: Record<string, unknown>) => ({
      data: { marketplaceJobPosting: { id: "1", contractTerms } },
    });
    expect(
      jobIsFixedPrice(
        detail({ contractType: "FIXED", fixedPriceContractTerms: { amount: {} } }),
      ),
    ).toBe(true);
    expect(jobIsFixedPrice(detail({ contractType: "HOURLY" }))).toBe(false);
    expect(jobIsFixedPrice(detail({ fixedPriceContractTerms: {} }))).toBe(true);
    expect(jobIsFixedPrice(detail({ hourlyContractTerms: {} }))).toBe(false);
  });

  it("reads job_type from a search row and bid_stats_basis from a detail", () => {
    expect(jobIsFixedPrice({ id: "1", job_type: "fixed" })).toBe(true);
    expect(jobIsFixedPrice({ id: "1", job_type: "hourly" })).toBe(false);
    expect(jobIsFixedPrice({ bid_stats_basis: { contract_type: "FIXED" } })).toBe(true);
    expect(jobIsFixedPrice({ id: "1" })).toBeUndefined();
  });
});

describe("askUserParts", () => {
  it("drops Upwork's instruction paragraph and keeps its question", () => {
    // ask_user from a real fixed-price preview.
    const text =
      'Before submitting a fixed-price proposal, the user must acknowledge Upwork\'s Dispute Assistance terms. Show the three paragraphs below as separate paragraphs, then ask "Do you understand?"\n\nFixed-price projects have a Dispute Assistance Program.\n\nProject funds are released when the client approves the work.\n\nIf you do the work and the client refuses to pay, Upwork can help mediate.';
    expect(askUserParts(text)).toEqual({
      paragraphs: [
        "Fixed-price projects have a Dispute Assistance Program.",
        "Project funds are released when the client approves the work.",
        "If you do the work and the client refuses to pay, Upwork can help mediate.",
      ],
      question: "Do you understand? Yes, I understand.",
    });
  });

  it("shows other questions whole", () => {
    expect(askUserParts("Confirm the client's terms.")).toEqual({
      paragraphs: ["Confirm the client's terms."],
      question: "I understand.",
    });
  });
});
