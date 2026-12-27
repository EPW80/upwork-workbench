import { test, expect } from "@playwright/test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { updateVault } from "../lib/mcp/vault";

test("stdio discovers all tools and reads work through the isolated upstream", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "workbench-stdio-"));
  const old = process.env.WORKBENCH_DATA_DIR;
  const client = new Client({ name: "fixture", version: "1" });
  try {
    process.env.WORKBENCH_DATA_DIR = dir;
    await updateVault(v => {
      v.tokens = { access_token: "local-test-token", token_type: "Bearer" } as never;
      v.selectedAccount = { orgUid: "org_a", role: "TALENT", name: "A", roleLabel: "Freelancer" };
    });
    await client.connect(new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "mcp/stdio.ts"],
      env: {
        WORKBENCH_DATA_DIR: dir,
        WORKBENCH_TEST_MODE: "1",
        WORKBENCH_TEST_UPSTREAM_URL: "http://127.0.0.1:3911/mcp",
      },
    }));
    expect((await client.listTools()).tools).toHaveLength(17);
    for (const [name, args, expected] of [
      ["list_offers", {}, "offer_1"],
      ["list_contracts", {}, "contract_1"],
      ["list_milestones", { contractId: "contract_1" }, "mile_1"],
      ["get_messages", { roomId: "room_1" }, "History for room_1"],
    ] as const) {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).toBeFalsy();
      expect(JSON.stringify(result.content)).toContain(expected);
    }
  } finally {
    await client.close();
    if (old === undefined) delete process.env.WORKBENCH_DATA_DIR;
    else process.env.WORKBENCH_DATA_DIR = old;
    await rm(dir, { recursive: true, force: true });
  }
});
