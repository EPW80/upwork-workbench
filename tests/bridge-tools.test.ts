import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  callUpwork: vi.fn(),
  sessionStatus: vi.fn(),
}));

vi.mock("@/lib/mcp/session", () => ({
  callUpwork: mocks.callUpwork,
  sessionStatus: mocks.sessionStatus,
  previewLedger: () => ({}),
}));

import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createWorkbenchServer } from "../lib/mcp/bridge-server";

let client: Client;

beforeEach(async () => {
  mocks.callUpwork.mockReset();
  mocks.sessionStatus.mockReset();
  mocks.sessionStatus.mockResolvedValue({
    connected: true,
    live: true,
    accounts: [],
    selectedAccount: {
      orgUid: "org_a",
      role: "TALENT",
      name: "A",
      roleLabel: "Freelancer",
    },
  });
  const server = createWorkbenchServer();
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([
    client.connect(clientTransport),
    server.connect(serverTransport),
  ]);
});

afterEach(async () => {
  await client.close();
});

describe("MCP bridge tool discovery", () => {
  it("exposes the expected 17 tools including the four read tools", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((tool) => tool.name).sort();
    expect(names).toHaveLength(17);
    expect(names).toContain("list_offers");
    expect(names).toContain("list_contracts");
    expect(names).toContain("list_milestones");
    expect(names).toContain("get_messages");
    for (const tool of tools) {
      if (
        ["list_offers", "list_contracts", "list_milestones", "get_messages"].includes(tool.name)
      ) {
        expect(tool.annotations?.readOnlyHint).toBe(true);
      }
    }
  });
});

describe("MCP bridge read tools", () => {
  it("lists offers through the selected account", async () => {
    mocks.callUpwork.mockResolvedValue({
      data: { offers: [{ id: "offer_1", status: "pending" }] },
    });

    const result = await client.callTool({
      name: "list_offers",
      arguments: {},
    });

    expect(mocks.callUpwork).toHaveBeenCalledWith(
      "list_offers",
      { action: "list" },
    );
    const text = (result.content as Array<{ type: string; text?: string }>)[0]
      .text;
    expect(JSON.parse(String(text))).toMatchObject({ offers: [{ id: "offer_1" }] });
    expect(result.isError).toBeFalsy();
  });

  it("lists contracts and milestones by contract id", async () => {
    mocks.callUpwork.mockResolvedValue({ data: { contracts: [] } });
    await client.callTool({ name: "list_contracts", arguments: {} });
    expect(mocks.callUpwork).toHaveBeenCalledWith(
      "list_contracts",
      { action: "search" },
    );

    mocks.callUpwork.mockResolvedValue({ data: { milestones: [] } });
    const result = await client.callTool({
      name: "list_milestones",
      arguments: { contractId: "contract_9" },
    });
    expect(mocks.callUpwork).toHaveBeenLastCalledWith(
      "list_milestones",
      { action: "list", contract_id: "contract_9" },
    );
    expect(result.isError).toBeFalsy();
  });

  it("reads one room's messages", async () => {
    mocks.callUpwork.mockResolvedValue({
      data: { messages: [{ text: "hello" }] },
    });

    const result = await client.callTool({
      name: "get_messages",
      arguments: { roomId: "room_1" },
    });

    expect(mocks.callUpwork).toHaveBeenCalledWith(
      "get_messages",
      { action: "list_messages", room_id: "room_1" },
    );
    const text = (result.content as Array<{ type: string; text?: string }>)[0]
      .text;
    expect(JSON.parse(String(text))).toMatchObject({
      messages: [{ text: "hello" }],
    });
  });

  it("reports invalid identifiers and upstream errors as tool errors", async () => {
    // A blank room id fails server-side input validation and surfaces as a
    // tool error without touching Upwork.
    const empty = await client.callTool({
      name: "get_messages",
      arguments: { roomId: "   " },
    });
    expect(empty.isError).toBe(true);
    expect(mocks.callUpwork).not.toHaveBeenCalled();

    mocks.callUpwork.mockRejectedValue(
      new Error("Select a freelancer account first."),
    );
    const rejected = await client.callTool({
      name: "list_offers",
      arguments: {},
    });
    expect(rejected.isError).toBe(true);
    const text = (rejected.content as Array<{ type: string; text?: string }>)[0]
      .text;
    expect(text).toContain("Select a freelancer account first.");
  });
});

it("passes only supported continuation arguments to Upwork", async () => {
  mocks.callUpwork.mockResolvedValue({ data: {} });
  await client.callTool({ name: "list_offers", arguments: { page: 2 } });
  expect(mocks.callUpwork).toHaveBeenCalledWith("list_offers", { action: "list", page: 2 });
  for (const name of ["list_proposals", "list_invitations"]) {
    await client.callTool({ name, arguments: { cursor: "next" } });
    expect(mocks.callUpwork).toHaveBeenLastCalledWith("list_freelancer_proposals", {
      action: name === "list_proposals" ? "list" : "invitations", cursor: "next",
    });
  }
  expect((await client.callTool({ name: "list_offers", arguments: { page: -1 } })).isError).toBe(true);
  expect(mocks.callUpwork).toHaveBeenCalledTimes(3);
});
