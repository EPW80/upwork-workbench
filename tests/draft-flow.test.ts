import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callUpwork: vi.fn(),
  sessionStatus: vi.fn(),
  refreshAccounts: vi.fn(),
  ledger: {
    remember: vi.fn(),
    assertPending: vi.fn(),
    consume: vi.fn(),
    peek: vi.fn(),
    clear: vi.fn(),
  },
}));

vi.mock("@/lib/mcp/session", () => ({
  callUpwork: mocks.callUpwork,
  sessionStatus: mocks.sessionStatus,
  refreshAccounts: mocks.refreshAccounts,
  previewLedger: () => mocks.ledger,
}));

import { draftCoverLetter } from "../lib/ai/draft";

const originalAnthropicKey = process.env.ANTHROPIC_API_KEY;
const originalOpenaiKey = process.env.OPENAI_API_KEY;

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ANTHROPIC_API_KEY = "test-key";
  mocks.sessionStatus.mockResolvedValue({
    live: true,
    connected: true,
    selectedAccount: {
      orgUid: "org_a",
      role: "TALENT",
      name: "A",
      roleLabel: "Freelancer",
    },
  });
  mocks.callUpwork.mockImplementation((tool: string) => {
    if (tool === "find_jobs") {
      return Promise.resolve({
        data: {
          can_apply: true,
          data: {
            marketplaceJobPosting: {
              id: "2135553798407415971",
              content: { title: "Forward Deployed Engineer" },
            },
          },
        },
      });
    }
    if (tool === "get_profile") {
      return Promise.resolve({ data: { title: "Backend engineer" } });
    }
    throw new Error(`unexpected upstream call: ${tool}`);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalAnthropicKey === undefined) delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY = originalAnthropicKey;
  if (originalOpenaiKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalOpenaiKey;
});

describe("cover letter drafting flow", () => {
  it("fetches only the job and the profile before calling the model", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ content: [{ type: "text", text: "Hello team" }] }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await draftCoverLetter({ jobId: "2135553798407415971" });

    const tools = mocks.callUpwork.mock.calls.map(([tool]) => tool).sort();
    expect(tools).toEqual(["find_jobs", "get_profile"]);
    expect(result.coverLetter).toBe("Hello team");
    expect(result.provider).toBe("anthropic");
    expect(result.jobId).toBe("2135553798407415971");
  });

  it("surfaces the provider error message without crashing on odd bodies", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "bad key" } }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      draftCoverLetter({ jobId: "2135553798407415971" }),
    ).rejects.toThrow("bad key");
    // Authentication failures are definitive: exactly one request.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a rate-limited Claude call once and succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: "slow down" } }), {
          status: 429,
          headers: { "content-type": "application/json", "retry-after": "1" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ content: [{ type: "text", text: "Hello again" }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await draftCoverLetter({ jobId: "2135553798407415971" });

    expect(result.coverLetter).toBe("Hello again");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.model).toBe("claude-sonnet-5-6");
  });

  it("retries an overloaded OpenAI call once and succeeds", async () => {
    process.env.OPENAI_API_KEY = "test-key";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("overloaded", {
          status: 503,
          headers: { "content-type": "text/plain" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ choices: [{ message: { content: "Hello team" } }] }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await draftCoverLetter({
      jobId: "2135553798407415971",
      provider: "openai",
    });

    expect(result.coverLetter).toBe("Hello team");
    expect(result.provider).toBe("openai");
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.model).toBe("gpt-5.4-mini");
  });

  it("does not retry a request that times out", async () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    const fetchMock = vi.fn().mockRejectedValue(abort);
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      draftCoverLetter({ jobId: "2135553798407415971" }),
    ).rejects.toThrow("took too long to draft");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("reports a friendly error when the model returns a non-JSON body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("<html>nope</html>", {
        status: 502,
        headers: { "content-type": "text/html" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      draftCoverLetter({ jobId: "2135553798407415971" }),
    ).rejects.toThrow(/HTTP 502/);
  });
});

for (const provider of ["openai", "anthropic"]) {
  it.each([400, 401, 429])("reports " + provider + " HTTP %i without early retries or keys", async status => {
    process.env.OPENAI_API_KEY = "test-key";
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { message: "Please wait test-key" } }),
      { status, headers: { "retry-after": "60" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    await expect(draftCoverLetter({ jobId: "2135553798407415971", provider }))
      .rejects.toThrow("Please wait [redacted]");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
}
