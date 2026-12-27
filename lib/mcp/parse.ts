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
    finalizeUrl: extractPreview(data).finalizeUrl,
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
        name:
          pickString(row, ["name", "display_name", "company_name"]) ??
          "Account",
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

export const PREVIEW_TYPES = [
  "proposal",
  "invitation",
  "offer",
  "milestone",
  "message",
  "save_job",
  "job_save",
] as const;

type PreviewType = (typeof PREVIEW_TYPES)[number];

function recognizedType(value: string | undefined): PreviewType | undefined {
  return PREVIEW_TYPES.includes(value as PreviewType)
    ? (value as PreviewType)
    : undefined;
}

export function upworkFinalizeUrl(
  value: string | undefined,
): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    const hostname = url.hostname.toLowerCase();
    return !url.username &&
      !url.password &&
      url.protocol === "https:" &&
      (hostname === "upwork.com" || hostname.endsWith(".upwork.com"))
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

function mutationRecords(data: unknown): Record<string, unknown>[] {
  if (!isRecord(data)) return [];
  const records: Record<string, unknown>[] = [data];
  const seen = new Set<unknown>(records);
  for (let index = 0; index < records.length && index < 12; index += 1) {
    const record = records[index];
    for (const key of ["result", "data", "preview"]) {
      const nested = record[key];
      if (isRecord(nested) && !seen.has(nested)) {
        seen.add(nested);
        records.push(nested);
      }
    }
  }
  return records;
}

export function extractPreview(data: unknown): {
  previewId?: string;
  type?: PreviewType;
  finalizeUrl?: string;
} {
  const records = mutationRecords(data);
  const previewObjects = records
    .map((record) => record.preview)
    .filter(isRecord);
  const sources = [...previewObjects, ...records];
  function readType(record: Record<string, unknown>) {
    return recognizedType(pickString(record, ["preview_type", "type"]));
  }

  // Do not pair a nested job id with a type from an unrelated wrapper.
  const explicit = records.find((record) =>
    pickString(record, ["preview_id", "previewId"]),
  );
  const nested = previewObjects.find((record) => pickString(record, ["id"]));
  const legacy = records.find(
    (record) => readType(record) && pickString(record, ["id"]),
  );
  const source = explicit ?? nested ?? legacy;
  const type =
    source && (readType(source) ?? sources.map(readType).find(Boolean));
  const previewId = explicit
    ? pickString(explicit, ["preview_id", "previewId"])
    : pickString(source, ["id"]);

  let finalizeUrl: string | undefined;
  for (const record of records) {
    finalizeUrl = upworkFinalizeUrl(
      pickString(record, ["finalize_url", "finalizeUrl"]),
    );
    if (finalizeUrl) break;
  }

  return {
    ...(previewId && type ? { previewId, type } : {}),
    ...(finalizeUrl ? { finalizeUrl } : {}),
  };
}
