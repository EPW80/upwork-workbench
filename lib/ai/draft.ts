import { prepareProposal } from "@/lib/mcp/upwork";
import {
  resolveDraftProvider,
  stripDraftFences,
  type DraftProvider,
  type DraftingAvailability,
  buildDraftPrompt,
} from "@/lib/ai/draft-prompt";

export type { DraftProvider, DraftingAvailability };
export { buildDraftPrompt, resolveDraftProvider, stripDraftFences };

const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-4-20250514";
const DEFAULT_OPENAI_MODEL = "gpt-4";

export function draftingAvailability(): DraftingAvailability {
  return {
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
  };
}

async function completeAnthropic(prompt: string): Promise<string> {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || DEFAULT_ANTHROPIC_MODEL,
      max_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const payload = (await response.json()) as {
    error?: { message?: string };
    content?: Array<{ type?: string; text?: string }>;
  };
  if (!response.ok) {
    throw new Error(payload.error?.message || "Claude could not draft the letter.");
  }
  const text = payload.content?.find((part) => part.type === "text")?.text;
  if (!text) throw new Error("Claude returned an empty draft.");
  return stripDraftFences(text);
}

async function completeOpenAI(prompt: string): Promise<string> {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ""}`,
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const payload = (await response.json()) as {
    error?: { message?: string };
    choices?: Array<{ message?: { content?: string } }>;
  };
  if (!response.ok) {
    throw new Error(payload.error?.message || "OpenAI could not draft the letter.");
  }
  const text = payload.choices?.[0]?.message?.content;
  if (!text) throw new Error("OpenAI returned an empty draft.");
  return stripDraftFences(text);
}

export async function draftCoverLetter(input: {
  jobId: string;
  provider?: string;
}): Promise<{ coverLetter: string; provider: DraftProvider; jobId: string }> {
  if (!input.jobId.trim()) {
    throw new Error("Choose a job before drafting a cover letter.");
  }
  const provider = resolveDraftProvider(input.provider, draftingAvailability());
  const bundle = await prepareProposal(input.jobId);
  const prompt = buildDraftPrompt({
    job: bundle.job,
    profile: bundle.profile,
  });
  const coverLetter =
    provider === "anthropic"
      ? await completeAnthropic(prompt)
      : await completeOpenAI(prompt);
  return { coverLetter, provider, jobId: bundle.numericId };
}
