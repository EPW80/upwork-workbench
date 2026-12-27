import * as z from "zod/v4";
import { ValidationError } from "@/lib/errors";
import { readJson } from "@/lib/request";
import { PREVIEW_TYPES } from "@/lib/mcp/parse";
import { FIXED_PRICE_DURATIONS, PAYMENT_MODES } from "@/lib/proposal-terms";

const id = (label: string) => z.string().trim().min(1, `${label} is required.`);
const confirmed = z.boolean().optional();
const accountId = id("Account id");
const bid = z.number().finite().positive("Bid amount must be positive.");
const optionalBid = bid.optional();
const base = { accountId, confirmed };
const previewAction = { ...base, replacementVerified: z.boolean().optional() };
// Fixed-price milestone; range, length and total are checked in
// fixedPriceTermsProblem so the API and the form give the same messages.
export const milestone = z.object({
  description: z.string(),
  amount: z.number().finite(),
  dueDate: z.string().optional(),
});

export const accountSelectionSchema = z.object({ orgUid: id("Account id") });
export const saveJobSchema = z.object({ ...base, jobId: id("Job id") });
export const draftSchema = z.object({
  jobId: id("Job id"),
  provider: z.enum(["anthropic", "openai"]).optional(),
});
export const proposalSchema = z.discriminatedUnion("intent", [
  z.object({
    ...previewAction,
    intent: z.literal("preview"),
    jobId: id("Job id"),
    coverLetter: z.string(),
    chargedAmount: bid,
    screeningAnswers: z
      .array(z.object({ question: z.string(), answer: z.string() }))
      .optional(),
    attachments: z.array(z.string()).max(10).optional(),
    portfolioProjectIds: z.array(z.string()).max(4).optional(),
    boostConnects: z.number().int().positive().optional(),
    estimatedDuration: z.enum(FIXED_PRICE_DURATIONS).optional(),
    paymentMode: z.enum(PAYMENT_MODES).optional(),
    milestones: z.array(milestone).max(100).optional(),
  }),
  z.object({
    ...base,
    intent: z.literal("confirm"),
    previewId: id("Preview id"),
    type: z.enum(PREVIEW_TYPES),
  }),
]);
export const workSchema = z.discriminatedUnion("intent", [
  z.object({
    ...previewAction,
    intent: z.literal("invitation"),
    invitationId: id("Invitation id"),
    action: z.enum(["accept_invitation", "decline_invitation"]),
    coverLetter: z.string().optional(),
    chargedAmount: optionalBid,
  }),
  z.object({
    ...previewAction,
    intent: z.literal("offer"),
    offerId: id("Offer id"),
    action: z.enum(["accept", "decline", "request_changes"]),
  }),
  z.object({
    ...previewAction,
    intent: z.literal("milestone"),
    milestoneId: id("Milestone id"),
    note: z.string().optional(),
  }),
  z.object({
    ...base,
    intent: z.literal("message"),
    roomId: id("Room id"),
    text: z.string(),
  }),
]);

export async function validatedJson<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<z.infer<S>> {
  const body = await readJson(request);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? "The request body is not valid.",
    );
  }
  return parsed.data;
}
