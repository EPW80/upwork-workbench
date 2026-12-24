import { NextResponse } from "next/server";
import { toErrorResponse } from "@/lib/errors";

export const NO_STORE = { "Cache-Control": "no-store" } as const;

export function jsonOk(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, { status, headers: NO_STORE });
}

export function jsonError(
  error: unknown,
  fallback = "Request failed",
): NextResponse {
  const mapped = toErrorResponse(error, fallback);
  return NextResponse.json(mapped.body, {
    status: mapped.status,
    headers: { ...NO_STORE, ...(mapped.headers ?? {}) },
  });
}

export async function readJson<T>(request: Request): Promise<T> {
  return (await request.json()) as T;
}
