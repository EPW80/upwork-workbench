import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mcp = vi.hoisted(() => ({
  tools: [
    "upwork__list_accounts",
    "upwork__find_jobs",
    "upwork__get_profile",
  ],
  connectCount: 0,
  finishAuthCount: 0,
  finishAuthHook: undefined as
    | ((params: URLSearchParams) => Promise<void>)
    | undefined,
}));

vi.mock("@modelcontextprotocol/client", () => {
  class UnauthorizedError extends Error {}
  class IssuerMismatchError extends Error {}
  class Client {
    async connect() {
      mcp.connectCount += 1;
    }
    async listTools() {
      return { tools: mcp.tools.map((name) => ({ name })) };
    }
    async callTool(
      params: { name: string; arguments?: Record<string, unknown> },
    ) {
      if (params.name.endsWith("list_accounts")) {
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
      throw new Error(`unexpected tool ${params.name}`);
    }
    async close() {}
  }
  class StreamableHTTPClientTransport {
    async close() {}
    async finishAuth(params: URLSearchParams) {
      mcp.finishAuthCount += 1;
      await mcp.finishAuthHook?.(params);
    }
  }
  return {
    Client,
    StreamableHTTPClientTransport,
    UnauthorizedError,
    IssuerMismatchError,
  };
});

import { disconnect, finishOAuth, sessionStatus } from "../lib/mcp/session";
import { readVault, updateVault } from "../lib/mcp/vault";
import { OAuthStateError } from "../lib/security/oauth-state";

let dir = "";
const originalDataDir = process.env.WORKBENCH_DATA_DIR;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "workbench-oauth-restart-"));
  process.env.WORKBENCH_DATA_DIR = dir;
  mcp.connectCount = 0;
  mcp.finishAuthCount = 0;
  mcp.finishAuthHook = async () => {
    // Mirror the real SDK: redeeming the code stores fresh tokens.
    await updateVault((vault) => {
      vault.tokens = {
        access_token: "restored",
        token_type: "Bearer",
      } as never;
    });
  };
  await updateVault((vault) => {
    vault.oauthState = "state_1";
    vault.codeVerifier = "verifier_1";
    vault.pendingAuth = { state: "state_1", startedAt: Date.now() };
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

describe("OAuth restart recovery", () => {
  it("completes a callback after the desk restarted between Connect and redirect", async () => {
    // No in-memory pending session: this is the process that came back up.
    await finishOAuth(
      new URLSearchParams({ state: "state_1", code: "code_1" }),
    );

    const status = await sessionStatus();
    expect(status.live).toBe(true);
    expect(mcp.finishAuthCount).toBe(1);
    expect(mcp.connectCount).toBe(1);

    const vault = await readVault();
    expect(vault.pendingAuth).toBeUndefined();
    expect(vault.codeVerifier).toBeUndefined();
    expect(vault.oauthState).toBeUndefined();
    expect(vault.tokens?.access_token).toBe("restored");
  });

  it("rejects a replayed callback because the flow was consumed atomically", async () => {
    const params = new URLSearchParams({ state: "state_1", code: "code_1" });
    await finishOAuth(params);
    const live = (await sessionStatus()).live;

    await expect(finishOAuth(params)).rejects.toThrow(
      "No Upwork sign-in is in progress. Start connect again.",
    );
    expect((await sessionStatus()).live).toBe(live);
    expect(mcp.finishAuthCount).toBe(1);
  });

  it("rejects an authorization older than ten minutes and clears it", async () => {
    await updateVault((vault) => {
      vault.pendingAuth = {
        state: "state_1",
        startedAt: Date.now() - 11 * 60_000,
      };
    });

    await expect(
      finishOAuth(new URLSearchParams({ state: "state_1", code: "code_1" })),
    ).rejects.toThrow("Upwork sign-in expired. Start connect again.");

    const vault = await readVault();
    expect(vault.pendingAuth).toBeUndefined();
    expect(vault.codeVerifier).toBeUndefined();
    expect(vault.oauthState).toBeUndefined();
    expect((await sessionStatus()).live).toBe(false);
  });

  it("a stale callback cannot disturb a newer authorization attempt", async () => {
    await updateVault((vault) => {
      vault.pendingAuth = { state: "state_new", startedAt: Date.now() };
    });

    await expect(
      finishOAuth(new URLSearchParams({ state: "state_1", code: "code_1" })),
    ).rejects.toBeInstanceOf(OAuthStateError);

    const vault = await readVault();
    expect(vault.pendingAuth).toEqual({ state: "state_new", startedAt: expect.any(Number) });
    expect(mcp.finishAuthCount).toBe(0);
    expect(mcp.connectCount).toBe(0);
  });

  it("requires a fresh sign-in for legacy pending flows without timestamps", async () => {
    await updateVault((vault) => {
      vault.pendingAuth = undefined;
    });

    await expect(
      finishOAuth(new URLSearchParams({ state: "state_1", code: "code_1" })),
    ).rejects.toThrow("No Upwork sign-in is in progress. Start connect again.");
    expect((await sessionStatus()).live).toBe(false);
  });

  it("consumes the pending flow when Upwork reports a cancellation", async () => {
    await expect(
      finishOAuth(
        new URLSearchParams({ state: "state_1", error: "access_denied" }),
      ),
    ).rejects.toThrow("Upwork sign-in was cancelled or rejected.");

    const vault = await readVault();
    expect(vault.pendingAuth).toBeUndefined();
    expect(vault.codeVerifier).toBeUndefined();
    expect(vault.oauthState).toBeUndefined();
    expect(mcp.finishAuthCount).toBe(0);
  });
});

it("does not erase a replacement flow while a callback fails", async () => {
  mcp.finishAuthHook = async () => {
    await updateVault((vault) => {
      vault.oauthState = "replacement";
      vault.codeVerifier = "new";
      vault.pendingAuth = { state: "replacement", startedAt: Date.now() };
    });
    throw new Error("exchange failed");
  };
  await expect(finishOAuth(new URLSearchParams("state=state_1&code=x")))
    .rejects.toThrow("exchange failed");
  expect(await readVault()).toMatchObject({ oauthState: "replacement", codeVerifier: "new" });
});

it("rejects a malformed timestamp without attempting an exchange", async () => {
  await updateVault((vault) => {
    vault.pendingAuth = { state: "state_1", startedAt: Date.now() + 60000 };
  });
  await expect(finishOAuth(new URLSearchParams("state=state_1&code=x")))
    .rejects.toThrow("expired");
  expect((await readVault()).codeVerifier).toBeUndefined();
});

it("pairs the verifier with the state even when two starts interleave", async () => {
  const { WorkbenchOAuthProvider } = await import("../lib/mcp/oauth-provider");
  const first = new WorkbenchOAuthProvider();
  const second = new WorkbenchOAuthProvider();
  const state = await first.state();
  const other = await second.state();
  await first.saveCodeVerifier("first");
  await second.saveCodeVerifier("second");
  await first.redirectToAuthorization(new URL("https://example.org/?state=" + state));
  await second.redirectToAuthorization(new URL("https://example.org/?state=" + other));
  await second.persistAttempt();
  await first.persistAttempt();
  expect(await readVault()).toMatchObject({ oauthState: state, codeVerifier: "first" });
});
