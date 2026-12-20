import { describe, expect, it } from "vitest";
import {
  buildDraftPrompt,
  resolveDraftProvider,
  stripDraftFences,
} from "../lib/ai/draft-prompt";

describe("cover letter drafting", () => {
  it("builds a prompt that forbids invented claims", () => {
    const prompt = buildDraftPrompt({
      job: { title: "API cleanup" },
      profile: { title: "Backend engineer" },
    });
    expect(prompt).toContain("Do not invent");
    expect(prompt).toContain("API cleanup");
    expect(prompt).toContain("Backend engineer");
  });

  it("prefers Claude when both providers are configured", () => {
    expect(
      resolveDraftProvider(undefined, { anthropic: true, openai: true }),
    ).toBe("anthropic");
  });

  it("requires the requested provider key", () => {
    expect(() =>
      resolveDraftProvider("openai", { anthropic: true, openai: false }),
    ).toThrow(/OPENAI_API_KEY/);
  });

  it("strips a fenced model reply", () => {
    expect(stripDraftFences("```\nHello team\n```")).toBe("Hello team");
  });
});
