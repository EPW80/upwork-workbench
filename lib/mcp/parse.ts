import type { CallToolResult } from "@modelcontextprotocol/client";
import { firstArray, isRecord, pickString } from "@/lib/json";

export type ToolPayload = {
  ok: boolean;
  isError: boolean;
  data: unknown;
  text: string;
  traceId?: string;
  retryAfterSeconds?: number;
  status?: string;
  errorCode?: string;
  finalizeUrl?: string;
};

function textFromContent(result: CallToolResult): string {
  return result.content
    .filter((item) => item.type === "text")
    .map((item) => item.text)
    .join("\n")
    .trim();
}

function parseMaybeJson(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return { text };
  }
}

export function parseToolResult(result: CallToolResult): ToolPayload {
  const text = textFromContent(result);
  const data =
    result.structuredContent !== undefined
      ? result.structuredContent
      : parseMaybeJson(text);
  const record = isRecord(data) ? data : undefined;
  const retry =
    record && typeof record.retry_after_seconds === "number"
      ? record.retry_after_seconds
      : undefined;

  return {
    ok: !result.isError,
    isError: Boolean(result.isError),
    data,
    text,
    traceId: pickString(record, ["trace_id", "traceId"]),
    retryAfterSeconds: retry,
    status: pickString(record, ["status"]),
    errorCode: pickString(record, ["error_code", "errorCode"]),
    finalizeUrl: pickString(record, ["finalize_url", "finalizeUrl"]),
  };
}

export type UpworkAccount = {
  orgUid: string;
  role: string;
  name: string;
  roleLabel: string;
  suspended: boolean;
};

export function parseAccounts(data: unknown): UpworkAccount[] {
  const rows = firstArray(data, ["accounts", "items", "results", "data"]);
  return rows.flatMap((row) => {
    if (!isRecord(row)) return [];
    const orgUid = pickString(row, ["org_uid", "orgUid", "uid", "id"]);
    const role = pickString(row, ["role"]) ?? "";
    if (!orgUid) return [];
    return [
      {
        orgUid,
        role,
        name: pickString(row, ["name", "display_name", "company_name"]) ?? "Account",
        roleLabel:
          pickString(row, ["role_label", "roleLabel"]) ??
          (role === "TALENT"
            ? "Freelancer"
            : role === "FL_AGENCY"
              ? "Agency"
              : role === "CLIENT"
                ? "Client"
                : role || "Account"),
        suspended: row.suspended === true,
      },
    ];
  });
}

export function extractPreview(data: unknown): {
  previewId?: string;
  type?: string;
} {
  if (!isRecord(data)) return {};
  const nested = isRecord(data.preview) ? data.preview : data;
  return {
    previewId: pickString(nested, ["preview_id", "previewId", "id"]),
    type: pickString(nested, ["type", "preview_type"]),
  };
}
