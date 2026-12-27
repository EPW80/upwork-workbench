import { ValidationError } from "@/lib/errors";

export type DraftProvider = "anthropic" | "openai";

export type DraftingAvailability = {
  anthropic: boolean;
  openai: boolean;
};

export function resolveDraftProvider(
  requested?: string,
  available: DraftingAvailability = { anthropic: false, openai: false },
): DraftProvider {
  if (requested === "anthropic" || requested === "openai") {
    if (!available[requested]) {
      throw new ValidationError(
        requested === "anthropic"
          ? "Set ANTHROPIC_API_KEY to draft with Claude."
          : "Set OPENAI_API_KEY to draft with OpenAI.",
      );
    }
    return requested;
  }
  if (available.anthropic) return "anthropic";
  if (available.openai) return "openai";
  throw new ValidationError(
    "Add ANTHROPIC_API_KEY or OPENAI_API_KEY to draft a cover letter. The draft still needs your review.",
  );
}

export function buildDraftPrompt(bundle: {
  job: unknown;
  profile: unknown;
}): string {
  return [
    "Draft a short Upwork proposal cover letter.",
    "Use only facts present in the job and profile JSON below.",
    "Do not invent clients, metrics, years of experience, rates, or results.",
    "If a required fact is missing, leave a clear placeholder for the freelancer to fill.",
    "Return only the cover letter text.",
    "",
    "Job JSON:",
    JSON.stringify(bundle.job, null, 2),
    "",
    "Profile JSON:",
    JSON.stringify(bundle.profile, null, 2),
  ].join("\n");
}

export function stripDraftFences(text: string): string {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:\w+)?\s*([\s\S]*?)\s*```$/);
  return (fenced?.[1] ?? trimmed).trim();
}
