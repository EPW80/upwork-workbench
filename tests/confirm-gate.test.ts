import { describe, expect, it } from "vitest";
import {
  ConfirmationRequiredError,
  PreviewLedger,
  PreviewMismatchError,
  requireConfirmation,
} from "../lib/security/confirm-gate";

describe("preview confirm gating", () => {
  it("blocks writes without explicit confirmation", () => {
    expect(() => requireConfirmation(false)).toThrow(ConfirmationRequiredError);
    expect(() => requireConfirmation(undefined)).toThrow(
      ConfirmationRequiredError,
    );
  });

  function remembered(ledger: PreviewLedger) {
    return ledger.remember({
      previewId: "prev_1",
      type: "proposal",
      accountId: "org_a",
      createdAt: Date.now(),
      target: "proposal:job_1",
    });
  }

  it("atomically reserves one matching account-owned preview", () => {
    const ledger = new PreviewLedger();
    remembered(ledger);
    expect(() => ledger.reserve("prev_1", "proposal", "org_a", false)).toThrow(
      ConfirmationRequiredError,
    );
    expect(ledger.reserve("prev_1", "proposal", "org_a", true).state).toBe(
      "confirming",
    );
    expect(() => ledger.reserve("prev_1", "proposal", "org_a", true)).toThrow(
      PreviewMismatchError,
    );
    expect(() => ledger.reserve("prev_1", "offer", "org_a", true)).toThrow(
      PreviewMismatchError,
    );
    expect(ledger.peek("prev_1")?.state).toBe("confirming");
  });

  it("restores only explicit rejection and stops confirmed or unknown retries", () => {
    const rejected = new PreviewLedger();
    remembered(rejected);
    rejected.reserve("prev_1", "proposal", "org_a", true);
    rejected.restorePending("prev_1");
    expect(rejected.peek("prev_1")?.state).toBe("pending");

    const confirmed = new PreviewLedger();
    remembered(confirmed);
    confirmed.reserve("prev_1", "proposal", "org_a", true);
    confirmed.markConfirmed("prev_1");
    expect(() =>
      confirmed.reserve("prev_1", "proposal", "org_a", true),
    ).toThrow(PreviewMismatchError);

    const unknown = new PreviewLedger();
    remembered(unknown);
    unknown.reserve("prev_1", "proposal", "org_a", true);
    unknown.markUnknown("prev_1");
    expect(() => unknown.reserve("prev_1", "proposal", "org_a", true)).toThrow(
      PreviewMismatchError,
    );
    expect(() =>
      unknown.checkReplacement("org_a", "proposal:job_1", false),
    ).toThrow(PreviewMismatchError);
    unknown.checkReplacement("org_a", "proposal:job_1", true);
    expect(unknown.peek("prev_1")?.state).toBe("unknown");
    expect(() => remembered(unknown)).toThrow(PreviewMismatchError);
  });

  it("never authorizes a preview owned by another account", () => {
    const ledger = new PreviewLedger();
    remembered(ledger);
    expect(() => ledger.reserve("prev_1", "proposal", "org_b", true)).toThrow(
      PreviewMismatchError,
    );
    expect(ledger.peek("prev_1")?.state).toBe("pending");
  });
});
