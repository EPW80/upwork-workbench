import { NextResponse } from "next/server";
import {
  ConfirmationRequiredError,
  PreviewMismatchError,
} from "@/lib/security/confirm-gate";
import { OAuthStateError } from "@/lib/security/oauth-state";

export const NO_STORE = { "Cache-Control": "no-store" } as const;

export function jsonOk(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

export function jsonError(error: unknown, fallback = "Request failed"): NextResponse {
  if (error instanceof ConfirmationRequiredError) {
    return NextResponse.json({ error: error.message }, { status: 409, headers: NO_STORE });
  }
  if (error instanceof PreviewMismatchError) {
    return NextResponse.json({ error: error.message }, { status: 409, headers: NO_STORE });
  }
  if (error instanceof OAuthStateError) {
    return NextResponse.json({ error: error.message }, { status: 400, headers: NO_STORE });
  }
  const message = error instanceof Error ? error.message : fallback;
  const status = message.includes("Sign in") ? 401 : 500;
  return NextResponse.json({ error: message }, { status, headers: NO_STORE });
}

export async function readJson<T>(request: Request): Promise<T> {
  return (await request.json()) as T;
}
