import { firstArray, isRecord, pickString } from "@/lib/json";

export function jobRows(payload: unknown): Record<string, unknown>[] {
  return firstArray(payload, ["jobs", "results", "items", "data"]).filter(
    isRecord,
  );
}

// find_jobs action=get nests the posting under data.marketplaceJobPosting,
// unlike search rows, which carry id/title at the top level.
function nestedPosting(
  job: Record<string, unknown>,
): Record<string, unknown> | undefined {
  const data = isRecord(job.data) ? job.data : undefined;
  if (data && isRecord(data.marketplaceJobPosting)) {
    return data.marketplaceJobPosting;
  }
  return isRecord(job.job) ? job.job : undefined;
}

export function jobId(job: Record<string, unknown>): string {
  const posting = nestedPosting(job);
  return (
    pickString(job, ["id", "job_id", "ciphertext", "uid"]) ??
    pickString(posting, ["id", "job_id", "ciphertext"]) ??
    ""
  );
}

export function jobTitle(job: Record<string, unknown>): string {
  const posting = nestedPosting(job);
  const content = posting && isRecord(posting.content) ? posting.content : undefined;
  return (
    pickString(job, ["title", "job_title", "name"]) ??
    pickString(posting, ["title"]) ??
    pickString(content, ["title"]) ??
    "Untitled job"
  );
}

// The cursor for the next page of search results. Upwork has used both flat
// and nested shapes, so check the likely spots.
export function jobCursor(payload: unknown): string {
  const read = (value: Record<string, unknown> | undefined) =>
    pickString(value, [
      "next_cursor",
      "nextCursor",
      "cursor",
      "next_page_cursor",
    ]);

  if (!isRecord(payload)) return "";
  const direct = read(payload);
  if (direct) return direct;

  const data = isRecord(payload.data) ? payload.data : undefined;
  const fromData = read(data);
  if (fromData) return fromData;

  const pagination =
    (data && isRecord(data.pagination) ? data.pagination : undefined) ??
    (isRecord(payload.pagination) ? payload.pagination : undefined);
  return read(pagination) ?? "";
}
