import {
  AccountMismatchError,
  ConfirmationRequiredError,
  PreviewMismatchError,
  VerificationRequiredError,
  UNCERTAIN_SUBMISSION_MESSAGE,
} from "@/lib/security/confirm-gate";
import { OAuthStateError } from "@/lib/security/oauth-state";

export class ValidationError extends Error {
  constructor(message = "That request was not valid.") {
    super(message);
    this.name = "ValidationError";
  }
}

export class AuthError extends Error {
  constructor(message = "Sign in to Upwork to continue.") {
    super(message);
    this.name = "AuthError";
  }
}

// The shared transport may be created by a different Next route bundle.
const rateLimitBrand = Symbol.for("upwork.workbench.rateLimit");
export class RateLimitError extends Error {
  readonly [rateLimitBrand] = true;

  static [Symbol.hasInstance](value: unknown): value is RateLimitError {
    return value instanceof Error && rateLimitBrand in value;
  }

  retryAfterSeconds?: number;

  constructor(
    message = "Upwork rate limit reached. Wait, then try again.",
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export class UpstreamError extends Error {
  verificationUrl?: string;

  constructor(
    message = "Upwork did not answer that request.",
    verificationUrl?: string,
  ) {
    super(message);
    this.name = "UpstreamError";
    this.verificationUrl = verificationUrl;
  }
}

// Distinct from a tool-level UpstreamError: that response definitively rejected
// the action, while this error means a dispatched request may have completed.
export class DeliveryUncertainError extends UpstreamError {
  constructor(verificationUrl = "https://www.upwork.com/nx/proposals/") {
    super(UNCERTAIN_SUBMISSION_MESSAGE, verificationUrl);
    this.name = "DeliveryUncertainError";
  }
}

export class VaultError extends Error {
  constructor(message = "The local Upwork vault could not be read.") {
    super(message);
    this.name = "VaultError";
  }
}

export type ErrorResponse = {
  status: number;
  body: {
    error: string;
    verificationUrl?: string;
    previewState?: "unknown";
    retryAfterSeconds?: number;
  };
  headers?: Record<string, string>;
};

// Pure mapping so it can be unit tested without the Next.js server runtime.
export function toErrorResponse(
  error: unknown,
  fallback = "Request failed",
): ErrorResponse {
  if (error instanceof VerificationRequiredError) {
    return {
      status: 409,
      body: {
        error: error.message,
        previewState: "unknown",
        verificationUrl: "https://www.upwork.com/",
      },
    };
  }
  if (
    error instanceof ConfirmationRequiredError ||
    error instanceof PreviewMismatchError ||
    error instanceof AccountMismatchError
  ) {
    return { status: 409, body: { error: error.message } };
  }
  if (error instanceof OAuthStateError || error instanceof ValidationError) {
    return { status: 400, body: { error: error.message } };
  }
  if (error instanceof AuthError) {
    return { status: 401, body: { error: error.message } };
  }
  if (error instanceof RateLimitError) {
    const retryAfterSeconds =
      Number.isFinite(error.retryAfterSeconds) &&
      (error.retryAfterSeconds ?? 0) > 0
        ? Math.ceil(error.retryAfterSeconds!)
        : undefined;
    return {
      status: 429,
      body: {
        error: error.message,
        ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      },
      ...(retryAfterSeconds
        ? { headers: { "Retry-After": String(retryAfterSeconds) } }
        : {}),
    };
  }
  if (error instanceof UpstreamError) {
    return {
      status: 502,
      body: {
        error:
          error instanceof DeliveryUncertainError
            ? UNCERTAIN_SUBMISSION_MESSAGE
            : error.message,
        ...(error.verificationUrl
          ? { verificationUrl: error.verificationUrl }
          : {}),
        ...(error instanceof DeliveryUncertainError
          ? { previewState: "unknown" as const }
          : {}),
      },
    };
  }
  if (error instanceof VaultError) {
    return { status: 500, body: { error: error.message } };
  }
  const message =
    error instanceof Error && error.message ? error.message : fallback;
  return { status: 500, body: { error: message } };
}
