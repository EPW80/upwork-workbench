import { MODEL_TIMEOUT_MS } from "@/lib/config";
import { ValidationError } from "@/lib/errors";
import { isRecord, pickString } from "@/lib/json";
import { getDraftContext } from "@/lib/mcp/upwork";
import {
  resolveDraftProvider,
  stripDraftFences,
  type DraftProvider,
  type DraftingAvailability,
  buildDraftPrompt,
} from "@/lib/ai/draft-prompt";

export type { DraftProvider, DraftingAvailability };
export { buildDraftPrompt, resolveDraftProvider, stripDraftFences };

const DEFAULT_ANTHROPIC_MODEL = "claude-sonnet-5-6";
const DEFAULT_OPENAI_MODEL = "gpt-5.4-mini";

export function draftingAvailability(): DraftingAvailability {
  return {
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
    openai: Boolean(process.env.OPENAI_API_KEY),
  };
}

type ModelReply = {
  ok: boolean;
  status: number;
  payload: unknown;
  raw: string;
};

async function fetchOnce(
  url: string,
  init: RequestInit,
  providerLabel: string,
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(MODEL_TIMEOUT_MS),
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError")
    ) {
      throw new Error(`${providerLabel} took too long to draft. Try again.`);
    }
    throw new Error(
      `Could not reach ${providerLabel}. Check your connection and API key.`,
    );
  }
}

// Transient provider conditions worth one retry. Authentication and
// validation failures are definitive and must surface immediately.
function backoffMsFrom(response: Response): number | undefined {
  if (response.status !== 429 && response.status < 500) return;
  const hint = response.headers.get("retry-after");
  if (!hint) return 1000;
  const delay = Number.isFinite(Number(hint))
    ? Number(hint) * 1000
    : Date.parse(hint) - Date.now();
  // A long provider cooldown exceeds the interactive retry budget.
  if (delay > 5000) return;
  return Number.isFinite(delay) ? Math.max(1000, delay) : 1000;
}

async function postJson(
  url: string,
  init: RequestInit,
  providerLabel: string,
): Promise<ModelReply> {
  let response = await fetchOnce(url, init, providerLabel);
  const delay = backoffMsFrom(response);
  if (delay !== undefined) {
    await response.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, delay));
    response = await fetchOnce(url, init, providerLabel);
  }

  let raw = "";
  try {
    raw = await response.text();
  } catch {
    raw = "";
  }
  let payload: unknown = {};
  try {
    payload = raw ? JSON.parse(raw) : {};
  } catch {
    payload = {};
  }
  return { ok: response.ok, status: response.status, payload, raw };
}

function errorMessageFrom(payload: unknown): string | undefined {
  if (!isRecord(payload)) return undefined;
  const nested = isRecord(payload.error) ? payload.error : undefined;
  let message = pickString(nested, ["message"]) ?? pickString(payload, ["error", "message"]);
  for (const key of [process.env.OPENAI_API_KEY, process.env.ANTHROPIC_API_KEY]) {
    if (key) message = message?.replaceAll(key, "[redacted]");
  }
  return message;
}

async function completeAnthropic(prompt: string): Promise<string> {
  const reply = await postJson(
    "https://api.anthropic.com/v1/messages",
    {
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
    },
    "Claude",
  );
  if (!reply.ok) {
    throw new Error(
      errorMessageFrom(reply.payload) ||
        `Claude could not draft the letter (HTTP ${reply.status}).`,
    );
  }
  const content =
    isRecord(reply.payload) && Array.isArray(reply.payload.content)
      ? reply.payload.content
      : [];
  const text = content
    .flatMap((part) =>
      isRecord(part) && part.type === "text" && typeof part.text === "string"
        ? [part.text]
        : [],
    )
    .join("\n")
    .trim();
  if (!text) throw new Error("Claude returned an empty draft.");
  return stripDraftFences(text);
}

async function completeOpenAI(prompt: string): Promise<string> {
  const reply = await postJson(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${process.env.OPENAI_API_KEY ?? ""}`,
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
        messages: [{ role: "user", content: prompt }],
      }),
    },
    "OpenAI",
  );
  if (!reply.ok) {
    throw new Error(
      errorMessageFrom(reply.payload) ||
        `OpenAI could not draft the letter (HTTP ${reply.status}).`,
    );
  }
  const choices =
    isRecord(reply.payload) && Array.isArray(reply.payload.choices)
      ? reply.payload.choices
      : [];
  const first = choices[0];
  const message =
    isRecord(first) && isRecord(first.message) ? first.message : undefined;
  const text = pickString(message, ["content"]);
  if (!text) throw new Error("OpenAI returned an empty draft.");
  return stripDraftFences(text);
}

export async function draftCoverLetter(input: {
  jobId: string;
  provider?: string;
}): Promise<{ coverLetter: string; provider: DraftProvider; jobId: string }> {
  if (!input.jobId.trim()) {
    throw new ValidationError("Choose a job before drafting a cover letter.");
  }
  const provider = resolveDraftProvider(input.provider, draftingAvailability());
  const bundle = await getDraftContext(input.jobId);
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
