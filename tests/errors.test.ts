import { describe, expect, it } from "vitest";
import {
  AuthError,
  RateLimitError,
  DeliveryUncertainError,
  UpstreamError,
  ValidationError,
  VaultError,
  toErrorResponse,
} from "../lib/errors";
import {
  ConfirmationRequiredError,
  PreviewMismatchError,
} from "../lib/security/confirm-gate";
import { OAuthStateError } from "../lib/security/oauth-state";
import { readJson } from "../lib/request";

describe("HTTP error mapping", () => {
  it("maps confirmation and preview failures to 409", () => {
    expect(toErrorResponse(new ConfirmationRequiredError()).status).toBe(409);
    expect(toErrorResponse(new PreviewMismatchError()).status).toBe(409);
  });

  it("maps bad input and OAuth state to 400", () => {
    expect(toErrorResponse(new ValidationError("miss")).status).toBe(400);
    expect(toErrorResponse(new OAuthStateError()).status).toBe(400);
  });

  it("maps missing sign-in to 401", () => {
    expect(toErrorResponse(new AuthError()).status).toBe(401);
  });

  it("maps rate limits to 429 with Retry-After", () => {
    const mapped = toErrorResponse(new RateLimitError("slow down", 12));
    expect(mapped.status).toBe(429);
    expect(mapped.headers?.["Retry-After"]).toBe("12");
    expect(mapped.body.retryAfterSeconds).toBe(12);
  });

  it("reports uncertain delivery with verification details and still uses 502", () => {
    const mapped = toErrorResponse(new DeliveryUncertainError());
    expect(mapped.status).toBe(502);
    expect(mapped.body.previewState).toBe("unknown");
    expect(mapped.body.error).toContain("did not confirm whether");
    expect(mapped.body.verificationUrl).toMatch(/^https:\/\/www\.upwork\.com\//);
  });

  it("omits Retry-After when no valid upstream duration exists", () => {
    const mapped = toErrorResponse(new RateLimitError("slow down"));
    expect(mapped.status).toBe(429);
    expect(mapped.headers).toBeUndefined();
  });

  it("maps upstream and vault failures to their own statuses", () => {
    expect(toErrorResponse(new UpstreamError("bad gateway")).status).toBe(502);
    expect(toErrorResponse(new VaultError("corrupt")).status).toBe(500);
  });

  it("falls back to 500 for unknown errors", () => {
    const mapped = toErrorResponse(new Error("boom"));
    expect(mapped.status).toBe(500);
    expect(mapped.body.error).toBe("boom");
  });
});

describe("JSON body reader", () => {
  it("parses a valid body", async () => {
    const request = new Request("http://127.0.0.1:3000/api/test", {
      method: "POST",
      body: JSON.stringify({ jobId: "123" }),
    });
    await expect(readJson(request)).resolves.toEqual({
      jobId: "123",
    });
  });

  it("rejects invalid JSON with a validation error", async () => {
    const request = new Request("http://127.0.0.1:3000/api/test", {
      method: "POST",
      body: "{not json",
    });
    await expect(readJson(request)).rejects.toBeInstanceOf(ValidationError);
  });

  it("rejects an empty body with a validation error", async () => {
    const request = new Request("http://127.0.0.1:3000/api/test", {
      method: "POST",
      body: "",
    });
    await expect(readJson(request)).rejects.toBeInstanceOf(ValidationError);
  });
});
