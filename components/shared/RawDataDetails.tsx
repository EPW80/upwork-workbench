import { useState } from "react";
import { pretty } from "@/components/shared/records";

// Collapsible home for the complete raw payload of a structured panel.
export function RawDataDetails({
  payload,
  summary = "Raw data",
}: {
  payload: unknown;
  summary?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{summary}</summary>
      {open && <pre className="preview">{pretty(payload)}</pre>}
    </details>
  );
}
