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
  sessionStatus,
} from "../lib/mcp/session";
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
