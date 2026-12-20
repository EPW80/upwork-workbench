export class OAuthStateError extends Error {
  constructor(message = "OAuth state mismatch") {
    super(message);
    this.name = "OAuthStateError";
  }
}

export function createOAuthState(): string {
  return crypto.randomUUID();
}

export function assertOAuthState(
  expected: string | undefined,
  actual: string | null,
): void {
  if (!expected || !actual || expected !== actual) {
    throw new OAuthStateError();
  }
}
