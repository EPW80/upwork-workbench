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

  it("requires a matching pending preview before confirm", () => {
    const ledger = new PreviewLedger();
    ledger.remember({
      previewId: "prev_1",
      type: "proposal",
      createdAt: Date.now(),
      summary: { ok: true },
    });

    expect(() => ledger.consume("prev_1", "proposal", false)).toThrow(
      ConfirmationRequiredError,
    );
    expect(() => ledger.consume("prev_2", "proposal", true)).toThrow(
      PreviewMismatchError,
    );
    expect(() => ledger.consume("prev_1", "offer", true)).toThrow(
      PreviewMismatchError,
    );

    const consumed = ledger.consume("prev_1", "proposal", true);
    expect(consumed.previewId).toBe("prev_1");
    expect(ledger.peek("prev_1")).toBeUndefined();
  });
});
