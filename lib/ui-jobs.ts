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

// Whether a job pays a fixed price. A job detail carries
// data.marketplaceJobPosting.contractTerms; a search row carries job_type
// ("fixed" or "hourly"). Undefined when neither says.
export function jobIsFixedPrice(job: Record<string, unknown>): boolean | undefined {
  const posting = nestedPosting(job);
  const terms =
    posting && isRecord(posting.contractTerms) ? posting.contractTerms : undefined;
  if (terms) {
    const type = pickString(terms, ["contractType"]);
    if (type) return /fixed/i.test(type);
    if (isRecord(terms.fixedPriceContractTerms)) return true;
    if (isRecord(terms.hourlyContractTerms)) return false;
  }
  const basis = isRecord(job.bid_stats_basis) ? job.bid_stats_basis : undefined;
  const type =
    pickString(basis, ["contract_type"]) ??
    pickString(job, ["job_type", "contract_type", "type"]);
  if (type && /fixed/i.test(type)) return true;
  if (type && /hourly/i.test(type)) return false;
  return undefined;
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
