import { firstArray, isRecord } from "@/lib/json";

export function jobRows(payload: unknown): Record<string, unknown>[] {
  return firstArray(payload, ["jobs", "results", "items", "data"]).filter(
    isRecord,
  );
}
