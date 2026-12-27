import { pretty } from "@/components/shared/records";

// Collapsible home for the complete raw payload of a structured panel.
export function RawDataDetails({
  payload,
  summary = "Raw data",
}: {
  payload: unknown;
  summary?: string;
}) {
  return (
    <details>
      <summary>{summary}</summary>
      <pre className="preview">{pretty(payload)}</pre>
    </details>
  );
}
