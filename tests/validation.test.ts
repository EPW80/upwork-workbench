import { describe, expect, it } from "vitest";
import { ValidationError } from "../lib/errors";
import {
  accountSelectionSchema,
  draftSchema,
  proposalSchema,
  saveJobSchema,
  validatedJson,
  workSchema,
} from "../lib/validation";
import { ConfirmationRequiredError } from "../lib/security/confirm-gate";
import { saveJob } from "../lib/mcp/upwork";

const schemas = [
  accountSelectionSchema,
  draftSchema,
  proposalSchema,
  saveJobSchema,
  workSchema,
];

async function requestWith(body: string): Promise<Request> {
  return new Request("http://127.0.0.1:3000/api/test", {
    method: "POST",
    body,
  });
}

describe("runtime request validation", () => {
  it.each(schemas)("rejects non-object request bodies %#", async (schema) => {
    for (const value of [null, [], "job", 7, true]) {
      await expect(
        validatedJson(await requestWith(JSON.stringify(value)), schema),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(
      validatedJson(await requestWith(""), schema),
    ).rejects.toBeInstanceOf(ValidationError);
    await expect(
      validatedJson(await requestWith("{bad"), schema),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects blank ids and unsupported discriminators/actions", () => {
    expect(accountSelectionSchema.safeParse({ orgUid: "  " }).success).toBe(
      false,
    );
    expect(proposalSchema.safeParse({ intent: "send" }).success).toBe(false);
    expect(
      workSchema.safeParse({
        intent: "offer",
        accountId: "org_a",
        offerId: "offer_1",
        action: "accept_everything",
      }).success,
    ).toBe(false);
  });

  it("rejects boolean, string, non-finite, and non-positive bids without coercion", () => {
    for (const chargedAmount of [
      true,
      "25",
      0,
      -1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ]) {
      expect(
        proposalSchema.safeParse({
          intent: "preview",
          accountId: "org_a",
          jobId: "job_1",
          coverLetter: "letter",
          chargedAmount,
        }).success,
      ).toBe(false);
    }
  });

  it("retains a missing explicit confirmation as a 409 gate, not malformed input", async () => {
    expect(saveJobSchema.parse({ accountId: "org_a", jobId: "job_1" })).toEqual(
      { accountId: "org_a", jobId: "job_1" },
    );
    await expect(saveJob("job_1", undefined)).rejects.toBeInstanceOf(
      ConfirmationRequiredError,
    );
  });

  it("validates confirmation preview ids and types", () => {
    expect(
      proposalSchema.safeParse({
        intent: "confirm",
        accountId: "org_a",
        previewId: "job_1",
        type: "hourly",
        confirmed: true,
      }).success,
    ).toBe(false);
  });
});
