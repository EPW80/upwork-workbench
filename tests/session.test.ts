import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mcp = vi.hoisted(() => ({
  tools: [
    "upwork__find_jobs",
    "upwork__save_job",
    "upwork__get_profile",
    "upwork__list_accounts",
    "upwork__get_tool_help",
    "upwork__manage_proposals",
    "upwork__confirm_preview",
  ],
  connectCount: 0,
  callTool: vi.fn(),
  connectHook: undefined as (() => Promise<void>) | undefined,
}));

vi.mock("@modelcontextprotocol/client", () => {
  class UnauthorizedError extends Error {
    constructor(message = "Unauthorized") {
      super(message);
      this.name = "UnauthorizedError";
    }
  }
  class IssuerMismatchError extends Error {}
  class Client {
    async connect(
      _transport: unknown,
      options: { timeout: number; signal: AbortSignal },
    ) {
      expect(options.timeout).toBe(20_000);
      expect(options.signal).toBeInstanceOf(AbortSignal);
      mcp.connectCount += 1;
      await mcp.connectHook?.();
    }
    async listTools(_params: unknown, options: { timeout: number }) {
      expect(options.timeout).toBe(20_000);
      return { tools: mcp.tools.map((name) => ({ name })) };
    }
    async callTool(
      params: { name: string; arguments?: Record<string, unknown> },
      options?: unknown,
    ) {
      return mcp.callTool(params, options);
    }
    async close() {}
  }
  class StreamableHTTPClientTransport {
    async close() {}
    async finishAuth() {}
  }
  return {
    Client,
    StreamableHTTPClientTransport,
    UnauthorizedError,
    IssuerMismatchError,
  };
});

import { UnauthorizedError } from "@modelcontextprotocol/client";
import {
  AuthError,
  RateLimitError,
  UpstreamError,
  toErrorResponse,
} from "../lib/errors";
import {
  callUpwork,
  disconnect,
  getLiveSession,
  previewLedger,
  sessionStatus,
} from "../lib/mcp/session";
import {
  confirmPendingPreview,
  FIXED_PRICE_TERMS_REQUIRED_MESSAGE,
  previewProposal,
} from "../lib/mcp/upwork";
import { updateVault } from "../lib/mcp/vault";

let dir = "";
const originalDataDir = process.env.WORKBENCH_DATA_DIR;

function accountsResult() {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({
          accounts: [{ org_uid: "org_a", role: "TALENT", name: "A" }],
        }),
      },
    ],
  };
}

function dataResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data) }],
  };
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "workbench-session-"));
  process.env.WORKBENCH_DATA_DIR = dir;
  mcp.connectCount = 0;
  mcp.connectHook = undefined;
  mcp.callTool.mockReset();
  await updateVault((vault) => {
    vault.tokens = {
      access_token: "token",
      token_type: "Bearer",
    } as never;
    vault.selectedAccount = {
      orgUid: "org_a",
      role: "TALENT",
      name: "A",
      roleLabel: "Freelancer",
    };
  });
});

afterEach(async () => {
  await disconnect(false);
  delete process.env.WORKBENCH_DATA_DIR;
  if (originalDataDir !== undefined) {
    process.env.WORKBENCH_DATA_DIR = originalDataDir;
  }
  await rm(dir, { recursive: true, force: true });
});

describe("session recovery", () => {
  it.each([
    [new UnauthorizedError("expired"), 401],
    [new Error("network unavailable"), 502],
  ] as const)("maps connection failure %s to %i", async (failure, status) => {
    mcp.connectHook = async () => {
      throw failure;
    };
    const result = await callUpwork("find_jobs").catch(toErrorResponse);
    expect(result).toMatchObject({ status });
    expect((await sessionStatus()).live).toBe(false);
    expect(mcp.callTool).not.toHaveBeenCalled();
  });

  it("drops the fresh session when the read retry is unauthorized", async () => {
    let calls = 0;
    mcp.callTool.mockImplementation(async ({ name }) => {
      if (name.endsWith("list_accounts")) return accountsResult();
      if (++calls === 1) throw new Error("network reset");
      throw new UnauthorizedError();
    });
    await expect(callUpwork("find_jobs")).rejects.toBeInstanceOf(AuthError);
    expect(calls).toBe(2);
    expect((await sessionStatus()).live).toBe(false);
  });

  it("retries a read once after a transport failure and reconnects", async () => {
    let findJobsCalls = 0;
    mcp.callTool.mockImplementation(
      async (params: { name: string; arguments?: Record<string, unknown> }) => {
        if (params.name.endsWith("list_accounts")) return accountsResult();
        if (params.name.endsWith("find_jobs")) {
          findJobsCalls += 1;
          if (findJobsCalls === 1) throw new Error("session not found");
          return dataResult({ jobs: [{ id: "job_1" }] });
        }
        throw new Error(`unexpected tool ${params.name}`);
      },
    );

    const payload = await callUpwork("find_jobs", { action: "smart_search" });

    expect(payload.data).toEqual({ jobs: [{ id: "job_1" }] });
    expect(findJobsCalls).toBe(2);
    expect(mcp.connectCount).toBe(2);
  });

  it("never replays a write after a transport failure", async () => {
    let saveCalls = 0;
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      if (params.name.endsWith("save_job")) {
        saveCalls += 1;
        throw new Error("connection reset");
      }
      throw new Error(`unexpected tool ${params.name}`);
    });

    await expect(
      callUpwork("save_job", { action: "save", job_id: "job_1" }),
    ).rejects.toBeInstanceOf(UpstreamError);
    expect(saveCalls).toBe(1);
  });

  it("maps an unauthorized transport failure to AuthError and drops the session", async () => {
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      throw new UnauthorizedError("expired");
    });

    await expect(
      callUpwork("get_profile", { action: "get" }),
    ).rejects.toBeInstanceOf(AuthError);

    const status = await sessionStatus();
    expect(status.live).toBe(false);
  });

  it("surfaces an upstream rate limit as a retryable RateLimitError", async () => {
    let calls = 0;
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      if (params.name.endsWith("find_jobs")) {
        calls += 1;
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: JSON.stringify({
                error: "rate limited",
                retry_after_seconds: 30,
              }),
            },
          ],
        };
      }
      throw new Error(`unexpected tool ${params.name}`);
    });

    const failure = await callUpwork("find_jobs", {
      action: "smart_search",
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(RateLimitError);
    expect((failure as RateLimitError).retryAfterSeconds).toBe(30);
    expect(calls).toBe(1);
  });

  it("recognizes a rate-limit code without a retry duration", async () => {
    mcp.callTool.mockImplementation(async (params: { name: string }) =>
      params.name.endsWith("list_accounts")
        ? accountsResult()
        : {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  error_code: "RATE_LIMITED",
                  error: "wait",
                }),
              },
            ],
          },
    );
    const failure = await callUpwork("find_jobs").catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(RateLimitError);
    expect((failure as RateLimitError).retryAfterSeconds).toBeUndefined();
  });

  it("deduplicates three simultaneous cold requests into one upstream session", async () => {
    let reads = 0;
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      reads += 1;
      return dataResult({ jobs: [] });
    });
    await Promise.all([
      callUpwork("find_jobs"),
      callUpwork("find_jobs"),
      callUpwork("find_jobs"),
    ]);
    expect(mcp.connectCount).toBe(1);
    expect(reads).toBe(3);
  });

  it("does not restore a session that finishes after disconnect", async () => {
    let release!: () => void;
    mcp.connectHook = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const connecting = getLiveSession();
    await vi.waitFor(() => expect(mcp.connectCount).toBe(1));
    await disconnect(false);
    release();
    await expect(connecting).rejects.toBeInstanceOf(AuthError);
    expect((await sessionStatus()).live).toBe(false);
    mcp.connectHook = undefined;
  });
});

describe("real session and preview integration", () => {
  async function createPreview() {
    // Restore the account bootstrap behavior for this call while returning a
    // normal proposal preview for manage_proposals.
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      return dataResult({ preview_id: "preview_1", type: "proposal" });
    });
    await previewProposal({
      accountId: "org_a",
      jobId: "job_1",
      coverLetter: "letter",
      chargedAmount: 25,
      confirmed: true,
    });
  }

  it("allows exactly one dispatch for simultaneous confirmations", async () => {
    await createPreview();
    let release!: () => void;
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    let confirms = 0;
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      confirms += 1;
      await waiting;
      return dataResult({ submitted: true });
    });
    const input = {
      previewId: "preview_1",
      type: "proposal",
      confirmed: true,
      accountId: "org_a",
    };
    const results = Promise.allSettled([
      confirmPendingPreview(input),
      confirmPendingPreview(input),
    ]);
    await vi.waitFor(() => expect(confirms).toBe(1));
    release();
    const settled = await results;
    expect(settled).toContainEqual({
      status: "fulfilled",
      value: { submitted: true },
    });
    expect(settled).toContainEqual({
      status: "rejected",
      reason: expect.objectContaining({
        name: "PreviewMismatchError",
      }),
    });
    expect(confirms).toBe(1);
    expect(previewLedger().peek("preview_1")?.state).toBe("confirmed");
  });

  it("retains a pending preview when reconnect fails before dispatch", async () => {
    await createPreview();
    mcp.callTool.mockRejectedValue(new Error("transport closed"));
    mcp.connectHook = async () => {
      throw new Error("offline");
    };
    await expect(callUpwork("find_jobs")).rejects.toBeInstanceOf(UpstreamError);
    mcp.callTool.mockClear();
    await expect(
      confirmPendingPreview({
        previewId: "preview_1",
        type: "proposal",
        confirmed: true,
        accountId: "org_a",
      }),
    ).rejects.toThrow("offline");
    expect(mcp.callTool).not.toHaveBeenCalled();
    expect(previewLedger().peek("preview_1")?.state).toBe("pending");
  });

  it("permits a manual retry after a definitive rejection", async () => {
    await createPreview();
    let confirms = 0;
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      confirms += 1;
      return confirms === 1
        ? {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({ error: "rejected" }),
              },
            ],
          }
        : dataResult({ submitted: true });
    });
    const input = {
      previewId: "preview_1",
      type: "proposal",
      confirmed: true,
      accountId: "org_a",
    };
    await expect(confirmPendingPreview(input)).rejects.toThrow("rejected");
    expect(previewLedger().peek("preview_1")?.state).toBe("pending");
    await expect(confirmPendingPreview(input)).resolves.toEqual({
      submitted: true,
    });
    expect(confirms).toBe(2);
  });

  it("blocks reconfirmation after dispatched transport uncertainty", async () => {
    await createPreview();
    let confirms = 0;
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      confirms += 1;
      throw new Error("socket reset");
    });
    const input = {
      previewId: "preview_1",
      type: "proposal",
      confirmed: true,
      accountId: "org_a",
    };
    await expect(confirmPendingPreview(input)).rejects.toThrow(
      "did not confirm whether",
    );
    expect(previewLedger().peek("preview_1")?.state).toBe("unknown");
    await expect(confirmPendingPreview(input)).rejects.toThrow(
      "did not confirm whether",
    );
    expect(confirms).toBe(1);
  });

  it("sends create params under the names Upwork accepts", async () => {
    // Upwork silently ignores unknown parameter names, so a wrong key would
    // drop screening answers or attachments without any error.
    const calls: Array<{ name: string; arguments?: Record<string, unknown> }> =
      [];
    mcp.callTool.mockImplementation(
      async (params: { name: string; arguments?: Record<string, unknown> }) => {
        if (params.name.endsWith("list_accounts")) return accountsResult();
        calls.push(params);
        return dataResult({ preview_id: "preview_9", type: "proposal" });
      },
    );
    await previewProposal({
      accountId: "org_a",
      jobId: "2137028773408008233",
      coverLetter: "letter",
      chargedAmount: 60,
      screeningAnswers: [
        { question: "Why you?", answer: "Because." },
        { question: "Blank", answer: "  " },
      ],
      attachments: ["file_1", " "],
      portfolioProjectIds: ["port_1"],
      boostConnects: 18,
      confirmed: true,
    });
    expect(calls).toHaveLength(1);
    const params = JSON.stringify(calls[0].arguments);
    expect(calls[0].arguments).toMatchObject({
      action: "create",
      params: {
        job_reference: "2137028773408008233",
        cover_letter: "letter",
        charged_amount: 60,
        answers: [{ question: "Why you?", answer: "Because." }],
        attachments: ["file_1"],
        portfolio_project_ids: ["port_1"],
        boost_connects: 18,
      },
    });
    expect(params).not.toContain("job_id");
    expect(params).not.toContain("screening_answers");
  });

  it("omits optional create params when none are given", async () => {
    const calls: Array<{ arguments?: { params?: Record<string, unknown> } }> =
      [];
    mcp.callTool.mockImplementation(
      async (params: {
        name: string;
        arguments?: { params?: Record<string, unknown> };
      }) => {
        if (params.name.endsWith("list_accounts")) return accountsResult();
        calls.push(params);
        return dataResult({ preview_id: "preview_10", type: "proposal" });
      },
    );
    await previewProposal({
      accountId: "org_a",
      jobId: "job_2",
      coverLetter: "letter",
      chargedAmount: 60,
      screeningAnswers: [],
      confirmed: true,
    });
    expect(Object.keys(calls[0].arguments?.params ?? {}).sort()).toEqual([
      "charged_amount",
      "cover_letter",
      "job_reference",
    ]);
  });

  it("sends fixed-price terms under Upwork's names", async () => {
    const calls: Array<{ arguments?: { params?: Record<string, unknown> } }> =
      [];
    mcp.callTool.mockImplementation(
      async (params: {
        name: string;
        arguments?: { params?: Record<string, unknown> };
      }) => {
        if (params.name.endsWith("list_accounts")) return accountsResult();
        calls.push(params);
        return dataResult({ preview_id: "preview_11", type: "proposal" });
      },
    );
    const result = await previewProposal({
      accountId: "org_a",
      jobId: "job_fixed",
      coverLetter: "letter",
      chargedAmount: 100,
      estimatedDuration: "less_than_1_month",
      paymentMode: "by_milestone",
      milestones: [
        { description: "Audit report", amount: 60, dueDate: "2027-01-10" },
        { description: "RLS fixes", amount: 40 },
      ],
      confirmed: true,
    });
    expect(calls[0].arguments?.params).toMatchObject({
      charged_amount: 100,
      estimated_duration: "less_than_1_month",
      payment_mode: "by_milestone",
      milestones: [
        { description: "Audit report", amount: 60, due_date: "2027-01-10" },
        { description: "RLS fixes", amount: 40 },
      ],
    });
    expect(result.preview.previewId).toBe("preview_11");
  });

  it("refuses milestones that do not add up before calling Upwork", async () => {
    let creates = 0;
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      creates += 1;
      return dataResult({ preview_id: "preview_12", type: "proposal" });
    });
    await expect(
      previewProposal({
        accountId: "org_a",
        jobId: "job_fixed",
        coverLetter: "letter",
        chargedAmount: 100,
        estimatedDuration: "less_than_1_month",
        paymentMode: "by_milestone",
        milestones: [{ description: "Audit", amount: 90 }],
        confirmed: true,
      }),
    ).rejects.toThrow("must match");
    expect(creates).toBe(0);
  });

  it("asks for fixed-price terms when Upwork says they are required", async () => {
    // Shape of Upwork's reply to a fixed-price create sent without terms.
    mcp.callTool.mockImplementation(async (params: { name: string }) => {
      if (params.name.endsWith("list_accounts")) return accountsResult();
      return dataResult({
        status: "terms_required",
        payment_options: ["by_milestone", "by_project"],
        next_step: "This is a fixed-price job. Ask the user how long…",
      });
    });
    await expect(
      previewProposal({
        accountId: "org_a",
        jobId: "job_fixed",
        coverLetter: "letter",
        chargedAmount: 100,
        confirmed: true,
      }),
    ).rejects.toThrow(FIXED_PRICE_TERMS_REQUIRED_MESSAGE);
  });
});
