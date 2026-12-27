import { isRecord } from "@/lib/json";

// Shared client-side request plumbing for the desk UI. ApiError carries the
// structured fields the confirmation and rate-limit flows depend on.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly verificationUrl?: string,
    readonly previewState?: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await response.text();
  let data: (T & { error?: string }) | undefined;
  if (text) {
    try {
      data = JSON.parse(text) as T & { error?: string };
    } catch {
      data = undefined;
    }
  }
  if (!response.ok) {
    const payload = data as
      | (T & {
          error?: string;
          verificationUrl?: string;
          previewState?: string;
          retryAfterSeconds?: number;
        })
      | undefined;
    throw new ApiError(
      payload?.error || `Request failed (${response.status})`,
      response.status,
      payload?.verificationUrl,
      payload?.previewState,
      payload?.retryAfterSeconds,
    );
  }
  if (!isRecord(data)) {
    throw new Error("The server returned an empty response.");
  }
  return data;
}
