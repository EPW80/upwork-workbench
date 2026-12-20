export class ConfirmationRequiredError extends Error {
  constructor(message = "This action needs an explicit confirmation.") {
    super(message);
    this.name = "ConfirmationRequiredError";
  }
}

export class PreviewMismatchError extends Error {
  constructor(message = "No matching pending preview is waiting for confirmation.") {
    super(message);
    this.name = "PreviewMismatchError";
  }
}

export type PendingPreview = {
  previewId: string;
  type: string;
  createdAt: number;
  summary: unknown;
};

export function requireConfirmation(confirmed: unknown): void {
  if (confirmed !== true) {
    throw new ConfirmationRequiredError();
  }
}

export class PreviewLedger {
  private pending = new Map<string, PendingPreview>();

  remember(preview: PendingPreview): void {
    this.pending.set(preview.previewId, preview);
  }

  peek(previewId: string): PendingPreview | undefined {
    return this.pending.get(previewId);
  }

  consume(previewId: string, type: string, confirmed: unknown): PendingPreview {
    requireConfirmation(confirmed);
    const preview = this.pending.get(previewId);
    if (!preview || preview.type !== type) {
      throw new PreviewMismatchError();
    }
    this.pending.delete(previewId);
    return preview;
  }

  clear(): void {
    this.pending.clear();
  }
}
