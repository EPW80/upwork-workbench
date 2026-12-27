export class ConfirmationRequiredError extends Error {
  constructor(message = "This action needs an explicit confirmation.") {
    super(message);
    this.name = "ConfirmationRequiredError";
  }
}

export class AccountMismatchError extends Error {
  constructor(
    message = "The selected Upwork account changed. Review the action again before submitting.",
  ) {
    super(message);
    this.name = "AccountMismatchError";
  }
}

export class PreviewMismatchError extends Error {
  constructor(
    message = "No matching pending preview is waiting for confirmation.",
  ) {
    super(message);
    this.name = "PreviewMismatchError";
  }
}

export type PreviewState = "pending" | "confirming" | "confirmed" | "unknown";

export type PendingPreview = {
  previewId: string;
  type: string;
  accountId: string;
  createdAt: number;
  target: string;
  verified?: boolean;
  state: PreviewState;
};

export type PreviewInput = Omit<PendingPreview, "state" | "verified">;

export const UNCERTAIN_SUBMISSION_MESSAGE =
  "Upwork did not confirm whether this action completed. Check your Upwork account before attempting another submission.";

export class VerificationRequiredError extends PreviewMismatchError {
  constructor() {
    super(UNCERTAIN_SUBMISSION_MESSAGE);
    this.name = "VerificationRequiredError";
  }
}

export function requireConfirmation(confirmed: unknown): void {
  if (confirmed !== true) {
    throw new ConfirmationRequiredError();
  }
}

export class PreviewLedger {
  constructor(private readonly entries = new Map<string, PendingPreview>()) {}

  remember(input: PreviewInput): PendingPreview {
    if (this.entries.has(input.previewId)) {
      throw new PreviewMismatchError(
        "Upwork returned an already registered preview.",
      );
    }
    // Only the latest draft of an action may be confirmed.
    for (const [id, entry] of this.entries) {
      if (
        entry.accountId === input.accountId &&
        entry.target === input.target
      ) {
        if (entry.state === "unknown" && !entry.verified)
          throw new VerificationRequiredError();
        if (entry.state === "confirming") throw new PreviewMismatchError();
        if (entry.state === "pending") this.entries.delete(id);
      }
    }
    const preview: PendingPreview = { ...input, state: "pending" };
    this.entries.set(preview.previewId, preview);
    return preview;
  }

  peek(previewId: string): PendingPreview | undefined {
    return this.entries.get(previewId);
  }

  reserve(
    previewId: string,
    type: string,
    accountId: string,
    confirmed: unknown,
  ): PendingPreview {
    requireConfirmation(confirmed);
    const preview = this.entries.get(previewId);
    if (
      !preview ||
      preview.type !== type ||
      preview.accountId !== accountId ||
      preview.state !== "pending"
    ) {
      if (preview?.state === "unknown" && preview.accountId === accountId) {
        throw new VerificationRequiredError();
      }
      throw new PreviewMismatchError(
        "The preview is absent, belongs to another account, or is already being confirmed.",
      );
    }
    preview.state = "confirming";
    return { ...preview };
  }

  restorePending(previewId: string): void {
    const preview = this.entries.get(previewId);
    if (preview?.state === "confirming") preview.state = "pending";
  }

  markConfirmed(previewId: string): void {
    const preview = this.entries.get(previewId);
    if (preview?.state === "confirming") preview.state = "confirmed";
  }

  markUnknown(previewId: string): void {
    const preview = this.entries.get(previewId);
    if (preview?.state === "confirming") preview.state = "unknown";
  }

  checkReplacement(accountId: string, target: string, verified: unknown): void {
    for (const entry of this.entries.values()) {
      if (entry.accountId !== accountId || entry.target !== target) continue;
      if (entry.state === "confirming")
        throw new PreviewMismatchError("Confirmation in progress.");
      if (entry.state !== "unknown" || entry.verified) continue;
      if (verified !== true) throw new VerificationRequiredError();
      // Keep the old ID blocked, even if Upwork returns it for a replacement.
      entry.verified = true;
    }
  }

  clear(): void {
    this.entries.clear();
  }
}
