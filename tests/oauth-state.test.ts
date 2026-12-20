import { describe, expect, it } from "vitest";
import {
  assertOAuthState,
  createOAuthState,
  OAuthStateError,
} from "../lib/security/oauth-state";

describe("OAuth state handling", () => {
  it("creates a non-empty state value", () => {
    expect(createOAuthState().length).toBeGreaterThan(10);
  });

  it("accepts a matching state", () => {
    expect(() => assertOAuthState("abc", "abc")).not.toThrow();
  });

  it("rejects a missing or mismatched state", () => {
    expect(() => assertOAuthState("abc", "xyz")).toThrow(OAuthStateError);
    expect(() => assertOAuthState(undefined, "abc")).toThrow(OAuthStateError);
    expect(() => assertOAuthState("abc", null)).toThrow(OAuthStateError);
  });
});
